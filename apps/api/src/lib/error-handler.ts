import type { NextFunction, Request, Response } from "express";
import { AuthorizationError, UnauthenticatedError } from "@smartcampus/auth";
import { failure, type ApiFailure, type ErrorCode } from "@smartcampus/contracts";
import { AiServiceUnavailableError } from "@smartcampus/ingest";
import {
  IntegrityCheckFailedError,
  InvalidStorageKeyError,
  PromotionRejectedError,
  StorageObjectNotFoundError,
} from "@smartcampus/storage";
import { ZodError } from "zod";
import { ApiError } from "./errors.js";
import type { Logger } from "./logger.js";
import { requestIdOf } from "./request-context.js";
import { reportExceptionToSentry } from "./sentry.js";
import { toValidationIssues } from "./validation.js";

export interface MappedError {
  readonly status: number;
  readonly code: ErrorCode;
  readonly message: string;
  readonly details?: unknown;
}

/**
 * Central error handler.
 *
 * Translates every known failure (authorization, validation, storage, AI,
 * Prisma, Multer, body parsing) into the shared failure envelope. Anything
 * unknown becomes a 500 whose only trace is the error *type* — the message can
 * echo request content, so it is deliberately not logged.
 */
export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const requestId = requestIdOf(req);
    const mapped = mapKnownError(err);

    if (mapped !== undefined) {
      const body: ApiFailure = failure(mapped.code, mapped.message, mapped.details, requestId);
      res.status(mapped.status).json(body);
      return;
    }

    logger.error("unhandled request error", {
      requestId,
      errorType: err instanceof Error ? err.name : typeof err,
    });
    reportExceptionToSentry(
      err,
      {
        requestId,
        method: req.method,
        path: req.path,
        service: "api",
      },
      logger,
    );

    const body: ApiFailure = failure(
      "INTERNAL_ERROR",
      "Unexpected server error",
      undefined,
      requestId,
    );
    res.status(500).json(body);
  };
}

/** Map a known error onto its HTTP answer, or `undefined` when it is unknown. */
export function mapKnownError(err: unknown): MappedError | undefined {
  if (err instanceof AuthorizationError) {
    return {
      status: 403,
      code: "FORBIDDEN",
      message: "You are not allowed to perform this action",
      details: { capability: err.capability },
    };
  }
  if (err instanceof UnauthenticatedError) {
    return { status: 401, code: "UNAUTHORIZED", message: err.message };
  }
  if (err instanceof ApiError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      ...(err.details === undefined ? {} : { details: err.details }),
    };
  }
  if (err instanceof ZodError) {
    return {
      status: 400,
      code: "VALIDATION_FAILED",
      message: "The request input is not valid",
      details: { issues: toValidationIssues(err) },
    };
  }
  if (err instanceof AiServiceUnavailableError) {
    return { status: 503, code: "INTERNAL_ERROR", message: err.message };
  }
  return (
    asAiDriverError(err) ??
    asStorageError(err) ??
    asPrismaError(err) ??
    asMulterError(err) ??
    asBodyParserError(err)
  );
}

function asAiDriverError(err: unknown): MappedError | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const candidate = err as {
    readonly name?: unknown;
    readonly statusCode?: unknown;
    readonly classified?: {
      readonly category?: unknown;
      readonly safeMessage?: unknown;
    };
  };
  if (candidate.name !== "AiDriverError" || candidate.classified === undefined) return undefined;
  const category = String(candidate.classified.category ?? "");
  const status =
    category === "REQUEST_INVALID"
      ? 400
      : category === "CONTEXT_LIMIT"
        ? 413
        : category === "SAFETY_REJECTION"
          ? 422
          : category === "KEY_RATE_LIMITED" || category === "KEY_QUOTA_EXCEEDED"
            ? 429
            : typeof candidate.statusCode === "number" &&
                (candidate.statusCode >= 500 || candidate.statusCode === 0)
              ? 503
              : 502;
  const code: ErrorCode =
    status === 400
      ? "BAD_REQUEST"
      : status === 422
        ? "UNPROCESSABLE_ENTITY"
        : status === 429
          ? "RATE_LIMITED"
          : "INTERNAL_ERROR";
  return {
    status,
    code,
    message: String(candidate.classified.safeMessage ?? "AI provider request failed"),
    details: { category },
  };
}

/**
 * Recognise the storage errors and map them onto the failure envelope.
 *
 * A rejected file is an answer, not a crash: the client gets a distinct,
 * machine-readable outcome and the permanent zone stays untouched
 * (AGENTS.md §5).
 */
export function asStorageError(err: unknown): MappedError | undefined {
  if (err instanceof PromotionRejectedError) {
    return {
      status: 422,
      code: "UNPROCESSABLE_ENTITY",
      message: err.message,
      details: { reason: err.reason },
    };
  }
  if (err instanceof IntegrityCheckFailedError) {
    return {
      status: 409,
      code: "CONFLICT",
      message: "The stored file does not match the accepted result",
    };
  }
  if (err instanceof StorageObjectNotFoundError) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: "The requested file does not exist",
    };
  }
  if (err instanceof InvalidStorageKeyError) {
    return {
      status: 400,
      code: "BAD_REQUEST",
      message: "The file key is not valid",
    };
  }
  return undefined;
}

/**
 * Recognise Prisma's known request errors by their `P####` code.
 *
 * Importing the generated runtime error class would couple the API to the
 * generated client path, so the shape is matched instead.
 */
export function asPrismaError(err: unknown): MappedError | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const candidate = err as {
    readonly name?: unknown;
    readonly code?: unknown;
    readonly clientVersion?: unknown;
  };
  if (typeof candidate.code !== "string" || !/^P\d{4}$/.test(candidate.code)) return undefined;
  if (
    candidate.name !== "PrismaClientKnownRequestError" &&
    typeof candidate.clientVersion !== "string"
  ) {
    return undefined;
  }
  switch (candidate.code) {
    case "P2002":
      return {
        status: 409,
        code: "CONFLICT",
        message: "A record with these details already exists",
      };
    case "P2025":
      return {
        status: 404,
        code: "NOT_FOUND",
        message: "The requested resource does not exist",
      };
    case "P2003":
    case "P2014":
      return {
        status: 409,
        code: "CONFLICT",
        message: "The operation conflicts with a related record",
      };
    default:
      return undefined;
  }
}

/** Recognise Multer upload errors by name and code. */
export function asMulterError(err: unknown): MappedError | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const candidate = err as { readonly name?: unknown; readonly code?: unknown };
  if (candidate.name !== "MulterError" || typeof candidate.code !== "string") return undefined;
  if (candidate.code === "LIMIT_FILE_SIZE") {
    return {
      status: 413,
      code: "BAD_REQUEST",
      message: "The uploaded file is too large",
    };
  }
  return {
    status: 400,
    code: "BAD_REQUEST",
    message: "The file upload is not valid",
  };
}

/**
 * Recognise the errors the body parser raises.
 *
 * They arrive as plain objects with a `type` property, so they are matched
 * by type rather than by `instanceof`.
 */
export function asBodyParserError(err: unknown): MappedError | undefined {
  if (typeof err !== "object" || err === null) return undefined;

  const candidate = err as { readonly type?: unknown };
  if (candidate.type === "entity.too.large") {
    return {
      status: 413,
      code: "BAD_REQUEST",
      message: "The request body is too large",
    };
  }
  if (candidate.type === "entity.parse.failed") {
    return {
      status: 400,
      code: "BAD_REQUEST",
      message: "The request body is not valid JSON",
    };
  }
  if (candidate.type === "encoding.unsupported" || candidate.type === "charset.unsupported") {
    return {
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "The request encoding is not supported",
    };
  }
  return undefined;
}
