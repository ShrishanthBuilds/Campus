import { parseCookie } from "cookie";
import type { Request, Response, Router } from "express";
import type { z } from "zod";
import {
  success,
  type AuthMePayload,
  type LogoutPayload,
  type MobileAuthSessionPayload,
} from "@smartcampus/contracts";
import {
  consumeOAuthTransaction,
  createOAuthTransaction,
  generateOpaqueToken,
  revokeAllUserSessions,
  revokeSessionById,
} from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../../auth/csrf.js";
import {
  generatePkcePair,
  OAuthProviderError,
  type VerifiedGoogleIdentity,
} from "../../auth/google-oauth.js";
import { requireAuth } from "../../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../../authz/authorize.js";
import { BadRequestError, UnauthenticatedRequestError } from "../../lib/errors.js";
import { validate, validated } from "../../lib/validation.js";
import {
  callbackQuerySchema,
  clearCookieString,
  clientIp,
  clientUserAgent,
  deriveWebStartUrl,
  logoutBodySchema,
  mapOAuthError,
  mapOAuthErrorToReason,
  mobileAuthBodySchema,
  OAUTH_STATE_COOKIE_NAME,
  signInWithVerifiedGoogleIdentity,
  startQuerySchema,
  toCookieString,
  type AuthRouteContext,
} from "./shared.js";

function wantsJsonCallbackResponse(req: Request, format: string | undefined): boolean {
  if (format === "json") return true;
  const accept = String(req.headers.accept ?? "");
  return !accept.includes("text/html");
}

function redirectToSignInWithError(
  res: Response,
  webOrigin: string,
  oauthError: string,
  isProduction: boolean,
  state?: string,
): void {
  res.append("Set-Cookie", clearCookieString(OAUTH_STATE_COOKIE_NAME, isProduction));
  if (state) {
    res.append(
      "Set-Cookie",
      clearCookieString(`${OAUTH_STATE_COOKIE_NAME}_${state.slice(0, 12)}`, isProduction),
    );
  }
  const base = webOrigin.replace(/\/$/, "");
  res.redirect(302, `${base}/signin?oauthError=${encodeURIComponent(oauthError)}`);
}

export function registerOAuthRoutes(router: Router, ctx: AuthRouteContext): void {
  const { options, nowFn, limitRoute } = ctx;
  router.get(
    "/auth/google/start",
    limitRoute("google_start"),
    validate({ query: startQuerySchema }),
    async (req, res) => {
      const { query } = validated<{ query: z.infer<typeof startQuerySchema> }>(req);
      const startUrl = deriveWebStartUrl(options.googleRedirectUri);
      if (query.surface === "web" && query.format !== "json") {
        const redirectUrl = new URL(options.googleRedirectUri);
        if (req.hostname && req.hostname.toLowerCase() !== redirectUrl.hostname.toLowerCase()) {
          res.redirect(302, startUrl);
          return;
        }
      }
      const now = nowFn();
      const state = generateOpaqueToken();
      const nonce = generateOpaqueToken();
      const pkce = generatePkcePair();
      const expiresAt = new Date(now.getTime() + options.oauthTransactionTtlMinutes * 60_000);

      let authorizationUrl: string;
      try {
        authorizationUrl = options.oauthAdapter.buildAuthorizationUrl({
          state,
          nonce,
          codeChallenge: pkce.codeChallenge,
          redirectUri: options.googleRedirectUri,
        });
      } catch (err) {
        if (query.surface === "web" && !wantsJsonCallbackResponse(req, query.format)) {
          redirectToSignInWithError(
            res,
            options.webOrigin,
            mapOAuthErrorToReason(err),
            options.isProduction,
          );
          return;
        }
        mapOAuthError(err);
      }

      await createOAuthTransaction(options.prisma, {
        state,
        nonce,
        codeVerifier: pkce.codeVerifier,
        surface: query.surface,
        expiresAt,
      });

      if (query.surface === "web") {
        const cookieOpts = {
          maxAgeSeconds: options.oauthTransactionTtlMinutes * 60,
          isProduction: options.isProduction,
        };
        res.append("Set-Cookie", toCookieString(OAUTH_STATE_COOKIE_NAME, state, cookieOpts));
        res.append(
          "Set-Cookie",
          toCookieString(`${OAUTH_STATE_COOKIE_NAME}_${state.slice(0, 12)}`, state, cookieOpts),
        );
      }

      if (query.surface === "mobile" || query.format === "json") {
        res.status(200).json(success({ authorizationUrl, state, startUrl }));
        return;
      }

      res.redirect(302, authorizationUrl);
    },
  );

  router.get(
    "/auth/google/callback",
    limitRoute("google_callback"),
    validate({ query: callbackQuerySchema }),
    async (req, res) => {
      const { query } = validated<{ query: z.infer<typeof callbackQuerySchema> }>(req);
      const now = nowFn();
      const prefersJson = wantsJsonCallbackResponse(req, query.format);

      if (query.error) {
        if (!prefersJson) {
          redirectToSignInWithError(
            res,
            options.webOrigin,
            query.error === "access_denied" ? "access_denied" : "provider_error",
            options.isProduction,
            query.state,
          );
          return;
        }
        throw new UnauthenticatedRequestError("Google sign-in was cancelled or denied");
      }

      if (!query.code || !query.state) {
        if (!prefersJson) {
          redirectToSignInWithError(
            res,
            options.webOrigin,
            "invalid_request",
            options.isProduction,
            query.state,
          );
          return;
        }
        throw new BadRequestError("Missing OAuth authorization code or state");
      }

      const tx = await consumeOAuthTransaction(options.prisma, query.state, now);
      if (tx === null) {
        if (!prefersJson) {
          redirectToSignInWithError(
            res,
            options.webOrigin,
            "expired",
            options.isProduction,
            query.state,
          );
          return;
        }
        throw new UnauthenticatedRequestError("Invalid or expired OAuth transaction");
      }

      if (tx.surface === "web") {
        const cookieHeader = req.headers.cookie;
        const cookies = typeof cookieHeader === "string" ? parseCookie(cookieHeader) : {};
        const perTxCookieName = `${OAUTH_STATE_COOKIE_NAME}_${query.state.slice(0, 12)}`;
        res.append("Set-Cookie", clearCookieString(OAUTH_STATE_COOKIE_NAME, options.isProduction));
        res.append("Set-Cookie", clearCookieString(perTxCookieName, options.isProduction));
        if (
          cookies[perTxCookieName] !== query.state &&
          cookies[OAUTH_STATE_COOKIE_NAME] !== query.state
        ) {
          console.warn(
            JSON.stringify({
              level: "warn",
              message: "oauth_state_mismatch_diag",
              host: req.hostname,
              hasCookieHeader: typeof cookieHeader === "string" && cookieHeader.length > 0,
              cookieNames: Object.keys(cookies),
              hasPerTxCookie: Object.prototype.hasOwnProperty.call(cookies, perTxCookieName),
              hasLegacyCookie: Object.prototype.hasOwnProperty.call(
                cookies,
                OAUTH_STATE_COOKIE_NAME,
              ),
            }),
          );
          if (!prefersJson) {
            redirectToSignInWithError(
              res,
              options.webOrigin,
              "state_mismatch",
              options.isProduction,
              query.state,
            );
            return;
          }
          throw new UnauthenticatedRequestError("OAuth state mismatch");
        }
      }

      let identity: VerifiedGoogleIdentity;
      try {
        identity = await options.oauthAdapter.exchangeAndVerifyCode({
          code: query.code,
          codeVerifier: tx.codeVerifier,
          expectedNonce: tx.nonce,
          redirectUri: options.googleRedirectUri,
        });
      } catch (err) {
        if (err instanceof OAuthProviderError && err.reason === "unverified_email") {
          await options.prisma.auditLog.create({
            data: {
              action: "reject",
              entityType: "oauth_login",
              ipAddress: clientIp(req),
              metadata: { reason: "unverified_email" },
            },
          });
        }
        if (tx.surface === "web" && !prefersJson) {
          redirectToSignInWithError(
            res,
            options.webOrigin,
            mapOAuthErrorToReason(err),
            options.isProduction,
            query.state,
          );
          return;
        }
        mapOAuthError(err);
      }

      const ua = clientUserAgent(req);
      const result = await signInWithVerifiedGoogleIdentity(options.prisma, identity, {
        surface: tx.surface,
        sessionTtlHours: options.sessionTtlHours,
        ipAddress: clientIp(req),
        ...(ua === undefined ? {} : { userAgent: ua }),
        now,
      });

      if (tx.surface === "web") {
        res.append(
          "Set-Cookie",
          toCookieString(options.sessionCookieName, result.token, {
            maxAgeSeconds: options.sessionTtlHours * 3600,
            isProduction: options.isProduction,
          }),
        );
        if (query.format === "json") {
          res.status(200).json(success<AuthMePayload>({ user: result.user }));
          return;
        }
        const needsOnboarding =
          result.user.role === "student" && result.user.branchIds.length === 0;
        const targetUrl = needsOnboarding
          ? `${options.webOrigin.replace(/\/$/, "")}/onboarding`
          : options.webOrigin;
        res.redirect(302, targetUrl);
        return;
      }

      const payload: MobileAuthSessionPayload = {
        token: result.token,
        expiresAt: result.expiresAt.toISOString(),
        user: result.user,
      };
      res.status(200).json(success(payload));
    },
  );

  router.post(
    "/auth/google/mobile",
    limitRoute("google_mobile"),
    validate({ body: mobileAuthBodySchema }),
    async (req, res) => {
      const { body } = validated<{ body: z.infer<typeof mobileAuthBodySchema> }>(req);
      const now = nowFn();

      let identity: VerifiedGoogleIdentity;
      if ("idToken" in body) {
        try {
          identity = await options.oauthAdapter.verifyNativeIdToken({
            idToken: body.idToken,
            ...(body.nonce === undefined ? {} : { expectedNonce: body.nonce }),
          });
        } catch (err) {
          mapOAuthError(err);
        }
      } else {
        const tx = await consumeOAuthTransaction(options.prisma, body.state, now);
        if (tx === null || tx.surface !== "mobile") {
          throw new UnauthenticatedRequestError("Invalid or expired mobile OAuth transaction");
        }
        try {
          identity = await options.oauthAdapter.exchangeAndVerifyCode({
            code: body.code,
            codeVerifier: tx.codeVerifier,
            expectedNonce: tx.nonce,
            redirectUri: options.googleRedirectUri,
          });
        } catch (err) {
          mapOAuthError(err);
        }
      }

      const ua = clientUserAgent(req);
      const result = await signInWithVerifiedGoogleIdentity(options.prisma, identity, {
        surface: "mobile",
        sessionTtlHours: options.sessionTtlHours,
        ipAddress: clientIp(req),
        ...(ua === undefined ? {} : { userAgent: ua }),
        now,
      });

      const payload: MobileAuthSessionPayload = {
        token: result.token,
        expiresAt: result.expiresAt.toISOString(),
        user: result.user,
      };
      res.status(200).json(success(payload));
    },
  );

  router.post(
    "/auth/logout",
    requireAuth(),
    requireCsrfForCookieAuth(options.webOrigin),
    validate({ body: logoutBodySchema }),
    async (req, res) => {
      const authReq = req as AuthenticatedRequest;
      const auth = authReq.auth!;
      const { body } = validated<{ body: z.infer<typeof logoutBodySchema> }>(req);
      const now = nowFn();

      let revokedCount = 0;
      if (body?.all === true) {
        revokedCount = await revokeAllUserSessions(options.prisma, auth.userId, "logout_all", now);
      } else if (auth.sessionId !== undefined) {
        const revoked = await revokeSessionById(options.prisma, auth.sessionId, "logout", now);
        revokedCount = revoked ? 1 : 0;
      }

      if (auth.authMethod === "cookie") {
        res.append(
          "Set-Cookie",
          clearCookieString(options.sessionCookieName, options.isProduction),
        );
      }

      await options.prisma.auditLog.create({
        data: {
          actorId: auth.userId,
          action: "logout",
          entityType: "session",
          ...(auth.sessionId === undefined ? {} : { entityId: auth.sessionId }),
          ipAddress: clientIp(req),
          metadata: { all: body?.all === true, revokedCount },
        },
      });

      const payload: LogoutPayload = { revokedCount };
      res.status(200).json(success(payload));
    },
  );
}
