import { stringifySetCookie } from "cookie";
import type { Request } from "express";
import { z } from "zod";
import type { AuthenticatedUser, UserRole, WhatsAppAccountSummary } from "@smartcampus/contracts";
import {
  createSessionRecord,
  resolvePrincipal,
  seedRoles,
  type PrismaClient,
} from "@smartcampus/database";
import type { EmailDeliveryAdapter } from "../../auth/email-delivery.js";
import {
  OAuthProviderError,
  type OAuthProviderAdapter,
  type VerifiedGoogleIdentity,
} from "../../auth/google-oauth.js";
import { ApiError, UnauthenticatedRequestError } from "../../lib/errors.js";
import type { createAuthRateLimiter, RateLimitStore } from "../../lib/rate-limit.js";

export const OAUTH_STATE_COOKIE_NAME = "smartcampus_oauth_state";

export interface AuthRouterOptions {
  readonly prisma: PrismaClient;
  readonly oauthAdapter: OAuthProviderAdapter;
  readonly emailDeliveryAdapter?: EmailDeliveryAdapter;
  readonly googleRedirectUri: string;
  readonly webOrigin: string;
  readonly sessionCookieName: string;
  readonly sessionTtlHours: number;
  readonly oauthTransactionTtlMinutes: number;
  readonly isProduction: boolean;
  readonly rateLimit?: {
    readonly windowSeconds: number;
    readonly maxIp: number;
    readonly maxEmail: number;
    readonly store?: RateLimitStore;
  };
  readonly now?: () => Date;
}

export const startQuerySchema = z.object({
  surface: z.enum(["web", "mobile"]).default("web"),
  format: z.enum(["redirect", "json"]).optional(),
});

export const callbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().min(1).max(100).optional(),
  format: z.enum(["redirect", "json"]).optional(),
});

/**
 * Derive the public browser-facing OAuth start URL that shares the exact same
 * origin and path prefix as `googleRedirectUri` so the state cookie is always
 * written on the callback host (e.g. `/auth/google/start` or `/api/backend/auth/google/start`).
 */
export function deriveWebStartUrl(googleRedirectUri: string): string {
  const redirectUrl = new URL(googleRedirectUri);
  const startPath = redirectUrl.pathname.endsWith("/callback")
    ? `${redirectUrl.pathname.slice(0, -"/callback".length)}/start`
    : "/auth/google/start";
  return `${redirectUrl.origin}${startPath}?surface=web`;
}

export const mobileAuthBodySchema = z.union([
  z.object({
    idToken: z.string().min(1),
    nonce: z.string().min(1).optional(),
  }),
  z.object({
    code: z.string().min(1),
    state: z.string().min(1),
  }),
]);

export const logoutBodySchema = z
  .object({
    all: z.boolean().optional(),
  })
  .optional();

export const passwordRegisterBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  role: z.enum(["student", "teacher"]).optional(),
});

export const passwordLoginBodySchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});

export const forgotPasswordBodySchema = z.object({
  email: z.string().trim().email().max(255),
});

export const resetPasswordBodySchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});

export function toCookieString(
  name: string,
  value: string,
  options: {
    readonly maxAgeSeconds: number;
    readonly isProduction: boolean;
  },
): string {
  return stringifySetCookie({
    name,
    value,
    httpOnly: true,
    secure: options.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: options.maxAgeSeconds,
  });
}

export function clearCookieString(name: string, isProduction: boolean): string {
  return stringifySetCookie({
    name,
    value: "",
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function clientIp(req: Request): string | null {
  return req.ip ?? null;
}

export function clientUserAgent(req: Request): string | undefined {
  const ua = req.headers["user-agent"];
  return typeof ua === "string" && ua.length > 0 ? ua.slice(0, 512) : undefined;
}

export async function signInWithVerifiedGoogleIdentity(
  prisma: PrismaClient,
  identity: VerifiedGoogleIdentity,
  context: {
    readonly surface: "web" | "mobile";
    readonly sessionTtlHours: number;
    readonly ipAddress: string | null;
    readonly userAgent?: string;
    readonly now: Date;
  },
): Promise<{
  readonly user: AuthenticatedUser;
  readonly token: string;
  readonly expiresAt: Date;
}> {
  if (!identity.emailVerified) {
    await prisma.auditLog.create({
      data: {
        action: "reject",
        entityType: "oauth_login",
        ipAddress: context.ipAddress,
        metadata: { reason: "unverified_email" },
      },
    });
    throw new ApiError(403, "FORBIDDEN", "Google email address must be verified");
  }

  let existing = await prisma.user.findFirst({
    where: {
      OR: [{ googleId: identity.googleId }, { email: identity.email }],
    },
    include: {
      role: true,
      whatsappAccounts: {
        where: { isVerified: true, revokedAt: null },
        take: 1,
      },
    },
  });

  if (existing === null) {
    let studentRole = await prisma.role.findUnique({ where: { name: "student" } });
    if (studentRole === null) {
      await seedRoles(prisma);
      studentRole = await prisma.role.findUniqueOrThrow({ where: { name: "student" } });
    }
    existing = await prisma.user.create({
      data: {
        email: identity.email,
        name: identity.name,
        photoUrl: identity.photoUrl,
        googleId: identity.googleId,
        emailVerified: true,
        emailVerifiedAt: context.now,
        roleId: studentRole.id,
        accountStatus: "active",
        isActive: true,
      },
      include: {
        role: true,
        whatsappAccounts: {
          where: { isVerified: true, revokedAt: null },
          take: 1,
        },
        teacherApprovals: {
          orderBy: { createdAt: "desc" },
          select: { status: true },
        },
      },
    });
  } else {
    existing = await prisma.user.update({
      where: { id: existing.id },
      data: {
        googleId: existing.googleId ?? identity.googleId,
        name: identity.name,
        photoUrl: identity.photoUrl,
        emailVerified: true,
        emailVerifiedAt: existing.emailVerifiedAt ?? context.now,
      },
      include: {
        role: true,
        whatsappAccounts: {
          where: { isVerified: true, revokedAt: null },
          take: 1,
        },
        teacherApprovals: {
          orderBy: { createdAt: "desc" },
          select: { status: true },
        },
      },
    });
  }

  if (!existing.isActive || existing.accountStatus !== "active") {
    await prisma.auditLog.create({
      data: {
        actorId: existing.id,
        action: "reject",
        entityType: "user",
        entityId: existing.id,
        ipAddress: context.ipAddress,
        metadata: { reason: "account_not_active", accountStatus: existing.accountStatus },
      },
    });
    throw new ApiError(403, "FORBIDDEN", "This account is suspended or deactivated");
  }

  const expiresAt = new Date(context.now.getTime() + context.sessionTtlHours * 3_600_000);
  const createdSession = await createSessionRecord(prisma, {
    userId: existing.id,
    surface: context.surface,
    expiresAt,
    ...(context.userAgent === undefined ? {} : { userAgent: context.userAgent }),
    ...(context.ipAddress === null ? {} : { ipAddress: context.ipAddress }),
  });

  await prisma.auditLog.create({
    data: {
      actorId: existing.id,
      action: "login",
      entityType: "session",
      entityId: createdSession.session.id,
      ipAddress: context.ipAddress,
      metadata: { surface: context.surface },
    },
  });

  const principal = await resolvePrincipal(prisma, existing.id);
  const wa = existing.whatsappAccounts[0];
  const whatsappAccount: WhatsAppAccountSummary | null =
    wa === undefined
      ? null
      : {
          id: wa.id,
          phoneE164: wa.phoneE164,
          isVerified: wa.isVerified,
          verifiedAt: wa.verifiedAt?.toISOString() ?? null,
        };

  return {
    token: createdSession.token,
    expiresAt,
    user: {
      id: existing.id,
      email: existing.email,
      name: existing.name,
      photoUrl: existing.photoUrl,
      role: existing.role.name as UserRole,
      accountStatus: existing.accountStatus,
      emailVerified: existing.emailVerified,
      branchIds: [...principal.branchIds],
      whatsappAccount,
    },
  };
}

export function mapOAuthErrorToReason(err: unknown): string {
  if (err instanceof OAuthProviderError) {
    return err.reason;
  }
  return "provider_error";
}

export function mapOAuthError(err: unknown): never {
  if (err instanceof OAuthProviderError) {
    if (err.reason === "unverified_email") {
      throw new ApiError(403, "FORBIDDEN", err.message);
    }
    if (err.reason === "not_configured") {
      throw new ApiError(500, "INTERNAL_ERROR", "Google OAuth is not configured");
    }
    throw new UnauthenticatedRequestError(err.message);
  }
  throw err;
}

export interface AuthRouteContext {
  readonly options: AuthRouterOptions;
  readonly nowFn: () => Date;
  readonly limitRoute: (routeKey: string) => ReturnType<typeof createAuthRateLimiter>;
}
