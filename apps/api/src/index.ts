import {
  loadAuthSecrets,
  loadConfig,
  loadS3Credentials,
  loadSmtpConfig,
  loadWhatsAppSessionMasterKey,
} from "@smartcampus/config";
import {
  createDatabaseClientFromEnv,
  loadDatabaseEnv,
  seedReferenceData,
} from "@smartcampus/database";
import { HttpAiServiceAdapter, MagicByteValidationAdapter } from "@smartcampus/ingest";
import {
  createFetchS3ClientPort,
  FileStorageService,
  LocalFileSystemStorage,
  S3CompatibleStorage,
} from "@smartcampus/storage";
import { createApp } from "./app.js";
import {
  ConsoleFallbackEmailDeliveryAdapter,
  SmtpEmailDeliveryAdapter,
} from "./auth/email-delivery.js";
import {
  GoogleOAuthProviderAdapter,
  UnconfiguredOAuthProviderAdapter,
} from "./auth/google-oauth.js";
import { WhatsAppCloudOtpDeliveryAdapter } from "./auth/otp-delivery.js";
import { createSessionMiddleware } from "./auth/session-middleware.js";
import { createLogger } from "./lib/logger.js";
import { createAcademicRouter } from "./routes/academic.js";
import { createAdminAiRouter } from "./routes/admin-ai.js";
import { createAdminJobsRouter } from "./routes/admin-jobs.js";
import { createAdminWhatsAppRouter } from "./routes/admin-whatsapp.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAiAssistantRouter } from "./routes/ai-assistant.js";
import { createApprovalsRouter } from "./routes/approvals.js";
import { createAssignmentsRouter } from "./routes/assignments.js";
import { createClassesRouter } from "./routes/classes.js";
import { createAuthRouter } from "./routes/auth.js";
import { createEventsRouter } from "./routes/events.js";
import { createFilesRouter } from "./routes/files.js";
import { createFriendsRouter } from "./routes/friends.js";
import { createLibraryRouter } from "./routes/library.js";
import { createNotificationsRouter } from "./routes/notifications.js";
import { createOnboardingRouter } from "./routes/onboarding.js";
import { createTimetableRouter } from "./routes/timetable.js";
import { createWhatsAppWebhookRouter } from "./routes/whatsapp-webhook.js";
import { AiRouterService } from "./services/ai-router.js";
import { BaileysWhatsAppManager } from "./services/baileys-whatsapp.js";
import { IngestionPipelineService } from "./services/ingestion.js";
import { JobQueueService } from "./services/job-queue.js";
import {
  FcmPushNotificationAdapter,
  NoopPushNotificationAdapter,
  startReminderScheduler,
} from "./services/notifications.js";
import { sharedRealtimeBus } from "./services/realtime-bus.js";
import { MetaWhatsAppOutboundAdapter } from "./services/whatsapp-bot.js";

const SERVICE_NAME = "api";
const VERSION = "0.1.0";

async function main(): Promise<void> {
  loadDatabaseEnv();
  // The whole configuration is read and validated once, here. Nothing else
  // in the process touches `process.env` (AGENTS.md §9).
  const config = loadConfig();
  const authSecrets = loadAuthSecrets();
  const logger = createLogger(SERVICE_NAME, config.logLevel);
  const prisma = createDatabaseClientFromEnv();
  await seedReferenceData(prisma).catch((err: unknown) => {
    logger.warn("reference seed failed on startup", {
      reason: err instanceof Error ? err.message : "unknown error",
    });
  });

  const oauthAdapter =
    authSecrets.googleClientId !== undefined && authSecrets.googleClientSecret !== undefined
      ? new GoogleOAuthProviderAdapter({
          clientId: authSecrets.googleClientId,
          clientSecret: authSecrets.googleClientSecret,
        })
      : new UnconfiguredOAuthProviderAdapter();

  const sessionMiddleware = createSessionMiddleware({
    prisma,
    sessionCookieName: config.auth.sessionCookieName,
  });

  const whatsappToken = process.env["WHATSAPP_TOKEN"]?.trim();
  const whatsappPhoneId = process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim();
  const metaOtpFallback =
    whatsappToken !== undefined &&
    whatsappToken !== "" &&
    whatsappPhoneId !== undefined &&
    whatsappPhoneId !== ""
      ? new WhatsAppCloudOtpDeliveryAdapter({
          accessToken: whatsappToken,
          phoneNumberId: whatsappPhoneId,
        })
      : undefined;

  const smtpConfig = loadSmtpConfig();
  const emailDeliveryAdapter = smtpConfig
    ? new SmtpEmailDeliveryAdapter(smtpConfig)
    : new ConsoleFallbackEmailDeliveryAdapter();

  const authRouter = createAuthRouter({
    prisma,
    oauthAdapter,
    emailDeliveryAdapter,
    googleRedirectUri: config.auth.googleRedirectUri,
    webOrigin: config.api.webOrigin,
    sessionCookieName: config.auth.sessionCookieName,
    sessionTtlHours: config.auth.sessionTtlHours,
    oauthTransactionTtlMinutes: config.auth.oauthTransactionTtlMinutes,
    isProduction: config.nodeEnv === "production",
    rateLimit: {
      windowSeconds: config.auth.rateLimit.windowSeconds,
      maxIp: config.auth.rateLimit.maxIp,
      maxEmail: config.auth.rateLimit.maxEmail,
    },
  });

  const onboardingRouter = createOnboardingRouter({ prisma, webOrigin: config.api.webOrigin });
  const approvalsRouter = createApprovalsRouter({ prisma, webOrigin: config.api.webOrigin });
  const adminRouter = createAdminRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    aiServiceUrl: config.ai.baseUrl,
  });
  const aiRouter = new AiRouterService({ prisma });
  const pushAdapter = FcmPushNotificationAdapter.fromEnv() ?? new NoopPushNotificationAdapter();
  const academicRouter = createAcademicRouter({ prisma, webOrigin: config.api.webOrigin });
  const timetableRouter = createTimetableRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    pushAdapter,
    aiRouter,
    aiServiceUrl: config.ai.baseUrl,
  });

  const s3Creds = loadS3Credentials();
  const storageAdapter =
    config.storage.driver === "s3" && s3Creds
      ? new S3CompatibleStorage({
          client: createFetchS3ClientPort({
            bucket: config.storage.s3.bucket,
            region: config.storage.s3.region,
            accessKeyId: s3Creds.accessKeyId,
            secretAccessKey: s3Creds.secretAccessKey,
            ...(config.storage.s3.endpoint === undefined
              ? {}
              : { endpoint: config.storage.s3.endpoint }),
            forcePathStyle: config.storage.s3.forcePathStyle,
          }),
        })
      : new LocalFileSystemStorage({
          quarantineRoot: config.storage.local.quarantineRoot,
          permanentRoot: config.storage.local.permanentRoot,
        });
  if (config.storage.driver === "s3" && !s3Creds) {
    logger.warn(
      "STORAGE_DRIVER=s3 configured without S3 credentials; falling back to local storage",
    );
  }
  const storageService = new FileStorageService({
    adapter: storageAdapter,
    temporaryTtlHours: config.storage.temporaryTtlHours,
  });
  const adminAiRouter = createAdminAiRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    routerService: aiRouter,
  });

  const ingestionService = new IngestionPipelineService({
    prisma,
    storage: storageService,
    validator: new MagicByteValidationAdapter({ maxUploadBytes: config.storage.maxUploadBytes }),
    analyzer: new HttpAiServiceAdapter({
      baseUrl: config.ai.baseUrl,
      timeoutSeconds: config.ai.timeoutSeconds,
    }),
    aiRouter,
  });
  const jobQueue = new JobQueueService({
    databaseUrl: process.env["DATABASE_URL"],
    logger,
    prisma,
    ingestion: ingestionService,
    pushAdapter,
    realtimeBus: sharedRealtimeBus,
  });
  const adminJobsRouter = createAdminJobsRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    jobQueue,
  });
  const filesRouter = createFilesRouter({
    prisma,
    storage: storageService,
    ingestion: ingestionService,
    jobQueue,
    maxUploadBytes: config.storage.maxUploadBytes,
    webOrigin: config.api.webOrigin,
    signingSecret: authSecrets.otpHmacSecret,
  });
  const baileysManager = new BaileysWhatsAppManager({
    prisma,
    masterKey: loadWhatsAppSessionMasterKey(),
    logger,
    maxUploadBytes: config.storage.maxUploadBytes,
    pushAdapter,
    ingestion: ingestionService,
    aiRouter,
  });
  const adminWhatsAppRouter = createAdminWhatsAppRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    manager: baileysManager,
  });
  const whatsappOutbound =
    whatsappToken !== undefined &&
    whatsappToken !== "" &&
    whatsappPhoneId !== undefined &&
    whatsappPhoneId !== ""
      ? new MetaWhatsAppOutboundAdapter({
          accessToken: whatsappToken,
          phoneNumberId: whatsappPhoneId,
        })
      : baileysManager;

  const libraryRouter = createLibraryRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    storage: storageService,
  });
  const assignmentsRouter = createAssignmentsRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    pushAdapter,
    storage: storageService,
    maxUploadBytes: config.storage.maxUploadBytes,
  });
  const aiAssistantRouter = createAiAssistantRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    aiRouter,
    pushAdapter,
  });
  const eventsRouter = createEventsRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    pushAdapter,
  });
  const notificationsRouter = createNotificationsRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    pushAdapter,
  });
  const classesRouter = createClassesRouter({
    prisma,
    webOrigin: config.api.webOrigin,
    pushAdapter,
    aiServiceUrl: config.ai.baseUrl,
    aiRouter,
  });
  const friendsRouter = createFriendsRouter({
    prisma,
    webOrigin: config.api.webOrigin,
  });
  const whatsappWebhookRouter = createWhatsAppWebhookRouter({
    prisma,
    verifyToken:
      process.env["WHATSAPP_VERIFY_TOKEN"] ?? process.env["WHATSAPP_WEBHOOK_VERIFY_TOKEN"],
    appSecret: process.env["WHATSAPP_APP_SECRET"],
    isProduction: config.nodeEnv !== "development",
    outbound: whatsappOutbound,
    pushAdapter,
    ingestion: ingestionService,
  });

  const app = createApp({
    serviceName: SERVICE_NAME,
    version: VERSION,
    checkDatabase: async () => {
      await prisma.$queryRawUnsafe("SELECT 1");
      return true;
    },
    checkAiService: async () => {
      const res = await fetch(`${config.ai.baseUrl}/health`, {
        signal: AbortSignal.timeout(2500),
      });
      return res.ok;
    },
    capabilities: {
      storageDriver: config.storage.driver === "s3" && s3Creds ? "s3" : "local",
      pushFcm: pushAdapter instanceof FcmPushNotificationAdapter,
      smtpEmail: Boolean(smtpConfig),
      whatsappCloud: Boolean(metaOtpFallback),
      ocrEngine: process.env["OCR_ENGINE"]?.trim() || "vision-llm",
    },
    webOrigin: config.api.webOrigin,
    logLevel: config.logLevel,
    requestIdHeader: config.api.requestIdHeader,
    bodyLimitBytes: config.api.bodyLimitBytes,
    sessionMiddleware,
    routers: [
      authRouter,
      onboardingRouter,
      approvalsRouter,
      adminRouter,
      adminAiRouter,
      adminJobsRouter,
      adminWhatsAppRouter,
      academicRouter,
      assignmentsRouter,
      aiAssistantRouter,
      timetableRouter,
      filesRouter,
      libraryRouter,
      eventsRouter,
      notificationsRouter,
      classesRouter,
      friendsRouter,
      whatsappWebhookRouter,
    ],
  });

  const reminderScheduler = startReminderScheduler({
    prisma,
    pushAdapter,
    onError: (err) => {
      logger.error("reminder scheduler error", {
        reason: err instanceof Error ? err.message : "unknown error",
      });
    },
  });

  const server = app.listen(config.api.port, config.api.host, () => {
    logger.info("api listening", {
      host: config.api.host,
      port: config.api.port,
      nodeEnv: config.nodeEnv,
    });
    void baileysManager.restoreIfSessionExists();
    void sharedRealtimeBus.connectDatabase(process.env["DATABASE_URL"]);
    void jobQueue.start(process.env["WORKER_INLINE"] !== "false");
  });
  // Keep-alive slightly above typical 60s reverse-proxy idle timeouts to avoid 502 races.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 120_000;

  // Also bind IPv6 loopback (::1) when listening on 127.0.0.1 so browsers that
  // resolve `localhost` to ::1 first connect immediately without timeout delays.
  const serverIpv6 =
    config.api.host === "127.0.0.1"
      ? app
          .listen(config.api.port, "::1", () => {
            logger.info("api listening ipv6 loopback", { host: "::1", port: config.api.port });
          })
          .on("error", () => undefined)
      : null;
  if (serverIpv6) {
    serverIpv6.keepAliveTimeout = 65_000;
    serverIpv6.headersTimeout = 66_000;
    serverIpv6.requestTimeout = 120_000;
  }

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("shutting down", { signal });

    // Hard deadline: never hang forever on a stuck connection.
    const forceExit = setTimeout(() => {
      logger.warn("graceful shutdown timed out; forcing exit");
      process.exit(1);
    }, 10_000);
    forceExit.unref();

    reminderScheduler.stop();
    void jobQueue.stop();
    void sharedRealtimeBus.close();
    void baileysManager.shutdown();
    serverIpv6?.closeIdleConnections?.();
    serverIpv6?.close();
    server.closeIdleConnections?.();

    server.close((closeError) => {
      if (closeError) {
        logger.error("error while closing server", { reason: closeError.message });
      }
      void prisma
        .$disconnect()
        .catch((err: unknown) => {
          logger.error("error while disconnecting database", {
            reason: err instanceof Error ? err.message : "unknown error",
          });
        })
        .finally(() => {
          clearTimeout(forceExit);
          process.exit(closeError ? 1 : 0);
        });
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    logger.error("unhandled promise rejection", {
      reason: reason instanceof Error ? reason.message : typeof reason,
    });
  });
  process.on("uncaughtException", (error) => {
    logger.error("uncaught exception", { reason: error.message });
    shutdown("uncaughtException");
  });
}

main().catch((error: unknown) => {
  // Never echo configuration values — only the failure itself.
  console.error(
    JSON.stringify({
      level: "error",
      service: SERVICE_NAME,
      message: "failed to start api",
      reason: error instanceof Error ? error.message : "unknown error",
    }),
  );
  process.exit(1);
});
