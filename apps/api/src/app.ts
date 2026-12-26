import compression from "compression";
import cors from "cors";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { failure, type ApiFailure } from "@smartcampus/contracts";
import { createErrorHandler } from "./lib/error-handler.js";
import { createLogger, type LogLevel } from "./lib/logger.js";
import {
  DEFAULT_REQUEST_ID_HEADER,
  requestIdMiddleware,
  requestIdOf,
} from "./lib/request-context.js";
import { requestLogger } from "./lib/request-logger.js";
import { buildOpenApiDocument, renderDocsHtml } from "./openapi.js";
import { createHealthRouter, type HealthRouterOptions } from "./routes/health.js";

export interface AppOptions extends HealthRouterOptions {
  /** Allowed browser origin for the web client. */
  readonly webOrigin: string;
  readonly logLevel?: LogLevel;
  /** Header that carries the request ID in and out. */
  readonly requestIdHeader?: string;
  /** Largest accepted JSON body, in bytes. */
  readonly bodyLimitBytes?: number;
  /**
   * Optional session authentication middleware, mounted before routes so every
   * protected route receives `req.auth` and `req.principal`.
   */
  readonly sessionMiddleware?: RequestHandler;
  /**
   * Additional routers, mounted after the built-in ones.
   *
   * The product routes of the later phases are mounted here, so that they
   * inherit the request ID, the request log, and the error envelope.
   */
  readonly routers?: readonly RequestHandler[];
}

const DEFAULT_BODY_LIMIT_BYTES = 1_048_576;

/**
 * Build the Express application.
 *
 * Every surface (web, mobile, WhatsApp) talks to this one app. Business
 * routes are added in later phases; the error envelope, the request ID, the
 * request log, and the CORS policy are established here so that those routes
 * inherit them.
 *
 * The order of the middleware matters:
 *
 *   1. security headers;
 *   2. the request ID — so that *every* later step can be traced;
 *   3. the request log — it reports the final status;
 *   4. compression, CORS and the body parsers;
 *   5. the routes;
 *   6. the not-found handler;
 *   7. the error handler.
 */
export function createApp(options: AppOptions): Express {
  const app = express();
  const logger = createLogger(options.serviceName, options.logLevel ?? "info");
  const requestIdHeader = options.requestIdHeader ?? DEFAULT_REQUEST_ID_HEADER;

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader(
      "Cross-Origin-Resource-Policy",
      req.path === "/health" ? "cross-origin" : "same-site",
    );
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    if (req.path === "/docs") {
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
      );
    } else {
      res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    }
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (process.env["NODE_ENV"] === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  app.use(requestIdMiddleware({ header: requestIdHeader }));
  app.use(requestLogger({ logger }));

  // Standards-compliant gzip/deflate/br negotiation with a 1KB threshold.
  // Level 4 reduces CPU time on low-core 1GB RAM hosts while keeping strong ratio.
  app.use(
    compression({
      level: 4,
      threshold: 1024,
      filter: (req, res) => {
        if (req.headers["x-no-compression"]) return false;
        if (String(req.query?.["stream"] ?? "") === "true") return false;
        if (
          req.path.endsWith("/stream") ||
          (req.headers.accept ?? "").includes("text/event-stream")
        ) {
          return false;
        }
        const ct = String(res.getHeader("Content-Type") ?? "");
        if (ct.includes("application/x-ndjson") || ct.includes("text/event-stream")) return false;
        return compression.filter(req, res);
      },
    }),
  );

  const allowedOrigins = new Set<string>();
  try {
    const parsedOrigin = new URL(options.webOrigin);
    allowedOrigins.add(parsedOrigin.origin);
    if (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1") {
      const portPart = parsedOrigin.port ? `:${parsedOrigin.port}` : "";
      allowedOrigins.add(`${parsedOrigin.protocol}//localhost${portPart}`);
      allowedOrigins.add(`${parsedOrigin.protocol}//127.0.0.1${portPart}`);
      allowedOrigins.add(`${parsedOrigin.protocol}//[::1]${portPart}`);
    }
  } catch {
    allowedOrigins.add(options.webOrigin);
  }

  app.use(
    cors({
      origin: (origin, callback) => {
        if (origin && allowedOrigins.has(origin)) {
          callback(null, origin);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", requestIdHeader],
      exposedHeaders: [requestIdHeader],
      maxAge: 600,
    }),
  );

  app.use(
    express.json({
      limit: options.bodyLimitBytes ?? DEFAULT_BODY_LIMIT_BYTES,
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: false }));

  if (options.sessionMiddleware !== undefined) {
    app.use(options.sessionMiddleware);
  }

  app.use(createHealthRouter(options));

  app.get("/openapi.json", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "public, max-age=300");
    res.status(200).json(buildOpenApiDocument());
  });

  app.get("/docs", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "public, max-age=300");
    res.status(200).type("html").send(renderDocsHtml());
  });

  for (const router of options.routers ?? []) {
    app.use(router);
  }

  app.use((req: Request, res: Response) => {
    const safePath = req.path.slice(0, 120);
    const body: ApiFailure = failure(
      "NOT_FOUND",
      `No route for ${req.method} ${safePath}`,
      undefined,
      requestIdOf(req),
    );
    res.status(404).json(body);
  });

  app.use(createErrorHandler(logger));

  return app;
}
