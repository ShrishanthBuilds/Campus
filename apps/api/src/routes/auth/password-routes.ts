import type { Router } from "express";
import type { z } from "zod";
import {
  success,
  type ForgotPasswordPayload,
  type PasswordAuthPayload,
  type ResetPasswordPayload,
} from "@smartcampus/contracts";
import {
  consumePasswordResetTokenAndSetPassword,
  createPasswordResetToken,
  loginWithPassword,
  PasswordAuthError,
  registerWithPassword,
} from "@smartcampus/database";
import { ConsoleFallbackEmailDeliveryAdapter } from "../../auth/email-delivery.js";
import { ApiError, UnauthenticatedRequestError } from "../../lib/errors.js";
import { validate, validated } from "../../lib/validation.js";
import {
  clientIp,
  clientUserAgent,
  forgotPasswordBodySchema,
  passwordLoginBodySchema,
  passwordRegisterBodySchema,
  resetPasswordBodySchema,
  toCookieString,
  type AuthRouteContext,
} from "./shared.js";

export function registerPasswordRoutes(router: Router, ctx: AuthRouteContext): void {
  const { options, nowFn, limitRoute } = ctx;
  const emailDelivery = options.emailDeliveryAdapter ?? new ConsoleFallbackEmailDeliveryAdapter();

  function mapPasswordAuthError(err: unknown): never {
    if (err instanceof PasswordAuthError) {
      if (err.reason === "google_account_exists" || err.reason === "email_exists") {
        throw new ApiError(409, "CONFLICT", err.message);
      }
      if (err.reason === "invalid_credentials") {
        throw new UnauthenticatedRequestError(err.message);
      }
      if (err.reason === "account_disabled") {
        throw new ApiError(403, "FORBIDDEN", err.message);
      }
      if (err.reason === "invalid_reset_token") {
        throw new ApiError(400, "BAD_REQUEST", err.message);
      }
    }
    throw err;
  }

  router.post(
    "/auth/register",
    limitRoute("register"),
    validate({ body: passwordRegisterBodySchema }),
    async (req, res) => {
      const { body } = validated<{ body: z.infer<typeof passwordRegisterBodySchema> }>(req);
      const now = nowFn();
      const ua = clientUserAgent(req);
      const ip = clientIp(req);

      let result;
      try {
        result = await registerWithPassword(options.prisma, {
          name: body.name,
          email: body.email,
          password: body.password,
          sessionTtlHours: options.sessionTtlHours,
          ...(ip === null ? {} : { ipAddress: ip }),
          ...(ua === undefined ? {} : { userAgent: ua }),
          now,
        });
      } catch (err) {
        if (
          err instanceof PasswordAuthError &&
          (err.reason === "email_exists" || err.reason === "google_account_exists")
        ) {
          const signInUrl = `${options.webOrigin.replace(/\/$/, "")}/signin`;
          await emailDelivery.sendPasswordResetEmail({
            to: body.email.trim().toLowerCase(),
            name: body.name.trim(),
            resetUrl: signInUrl,
            expiresInMinutes: 15,
          });
          res.status(202).json(
            success({
              registered: false,
              message:
                "If this email is eligible, registration instructions have been sent. Please check your inbox.",
            }),
          );
          return;
        }
        mapPasswordAuthError(err);
      }

      res.append(
        "Set-Cookie",
        toCookieString(options.sessionCookieName, result.token, {
          maxAgeSeconds: options.sessionTtlHours * 3600,
          isProduction: options.isProduction,
        }),
      );

      const payload: PasswordAuthPayload = {
        user: result.user,
        needsOnboarding: result.needsOnboarding,
      };
      res.status(201).json(success(payload));
    },
  );

  router.post(
    "/auth/login",
    limitRoute("login"),
    validate({ body: passwordLoginBodySchema }),
    async (req, res) => {
      const { body } = validated<{ body: z.infer<typeof passwordLoginBodySchema> }>(req);
      const now = nowFn();
      const ua = clientUserAgent(req);
      const ip = clientIp(req);

      let result;
      try {
        result = await loginWithPassword(options.prisma, {
          email: body.email,
          password: body.password,
          sessionTtlHours: options.sessionTtlHours,
          ...(ip === null ? {} : { ipAddress: ip }),
          ...(ua === undefined ? {} : { userAgent: ua }),
          now,
        });
      } catch (err) {
        mapPasswordAuthError(err);
      }

      res.append(
        "Set-Cookie",
        toCookieString(options.sessionCookieName, result.token, {
          maxAgeSeconds: options.sessionTtlHours * 3600,
          isProduction: options.isProduction,
        }),
      );

      const payload: PasswordAuthPayload = {
        user: result.user,
        needsOnboarding: result.needsOnboarding,
      };
      res.status(200).json(success(payload));
    },
  );

  router.post(
    "/auth/forgot-password",
    limitRoute("forgot_password"),
    validate({ body: forgotPasswordBodySchema }),
    async (req, res) => {
      const { body } = validated<{ body: z.infer<typeof forgotPasswordBodySchema> }>(req);
      const now = nowFn();
      const ttlMinutes = 15;
      const issued = await createPasswordResetToken(options.prisma, {
        email: body.email,
        ttlMinutes,
        now,
      });

      if (issued !== null) {
        const resetUrl = `${options.webOrigin.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(issued.rawToken)}`;
        await emailDelivery.sendPasswordResetEmail({
          to: issued.user.email,
          name: issued.user.name,
          resetUrl,
          expiresInMinutes: ttlMinutes,
        });
        await options.prisma.auditLog.create({
          data: {
            actorId: issued.user.id,
            action: "create",
            entityType: "password_reset_token",
            ipAddress: clientIp(req),
            metadata: { ttlMinutes },
          },
        });
      }

      const payload: ForgotPasswordPayload = {
        sent: true,
        message:
          "If an account exists for that email, a verification link to reset your password has been sent.",
      };
      res.status(200).json(success(payload));
    },
  );

  router.post(
    "/auth/reset-password",
    limitRoute("reset_password"),
    validate({ body: resetPasswordBodySchema }),
    async (req, res) => {
      const { body } = validated<{ body: z.infer<typeof resetPasswordBodySchema> }>(req);
      const now = nowFn();

      let updated;
      try {
        updated = await consumePasswordResetTokenAndSetPassword(options.prisma, {
          token: body.token,
          newPassword: body.newPassword,
          now,
        });
      } catch (err) {
        mapPasswordAuthError(err);
      }

      await options.prisma.auditLog.create({
        data: {
          actorId: updated.userId,
          action: "update",
          entityType: "user_password",
          entityId: updated.userId,
          ipAddress: clientIp(req),
          metadata: { method: "email_reset_token" },
        },
      });

      const payload: ResetPasswordPayload = {
        reset: true,
        message: "Password updated successfully. You can now sign in with your new password.",
      };
      res.status(200).json(success(payload));
    },
  );
}
