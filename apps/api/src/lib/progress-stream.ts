import type { Request, Response } from "express";
import { failure, type ApiFailure } from "@smartcampus/contracts";
import { mapKnownError } from "./error-handler.js";
import { requestIdOf } from "./request-context.js";

export type ProgressStage = "reading" | "ai_thinking" | "parsing";

export interface ProgressResponder {
  readonly isStreaming: boolean;
  sendStage(stage: ProgressStage, label: string): void;
  sendResult(statusCode: number, payload: unknown): void;
  sendError(err: unknown): void;
}

/**
 * Create an optional NDJSON progress stream responder when the client requests
 * `?stream=true` or `Accept: application/x-ndjson`. Falls back to standard JSON.
 */
export function createProgressResponder(req: Request, res: Response): ProgressResponder {
  const wantsStream =
    String(req.query?.["stream"] ?? "") === "true" ||
    Boolean(req.headers.accept?.includes("application/x-ndjson"));

  let headersInitialized = false;

  const ensureStreamHeaders = () => {
    if (headersInitialized || res.headersSent) return;
    headersInitialized = true;
    res.status(200);
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
  };

  return {
    isStreaming: wantsStream,
    sendStage(stage, label) {
      if (!wantsStream || res.writableEnded) return;
      ensureStreamHeaders();
      res.write(`${JSON.stringify({ type: "stage", stage, label })}\n`);
    },
    sendResult(statusCode, payload) {
      if (!wantsStream) {
        res.status(statusCode).json(payload);
        return;
      }
      if (res.writableEnded) return;
      ensureStreamHeaders();
      res.write(`${JSON.stringify({ type: "result", status: statusCode, payload })}\n`);
      res.end();
    },
    sendError(err) {
      if (!wantsStream) {
        throw err;
      }
      if (res.writableEnded) return;
      const mapped = mapKnownError(err);
      const requestId = requestIdOf(req);
      const body: ApiFailure = mapped
        ? failure(mapped.code, mapped.message, mapped.details, requestId)
        : failure("INTERNAL_ERROR", "Unexpected server error", undefined, requestId);
      ensureStreamHeaders();
      res.write(
        `${JSON.stringify({ type: "result", status: mapped?.status ?? 500, payload: body })}\n`,
      );
      res.end();
    },
  };
}
