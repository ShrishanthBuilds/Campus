import { loadConfig } from "@smartcampus/config";
import { createDatabaseClientFromEnv, loadDatabaseEnv } from "@smartcampus/database";
import { HttpAiServiceAdapter, MagicByteValidationAdapter } from "@smartcampus/ingest";
import { FileStorageService, LocalFileSystemStorage } from "@smartcampus/storage";
import { createLogger } from "./lib/logger.js";
import { AiRouterService } from "./services/ai-router.js";
import { IngestionPipelineService } from "./services/ingestion.js";
import { JobQueueService } from "./services/job-queue.js";
import {
  FcmPushNotificationAdapter,
  NoopPushNotificationAdapter,
} from "./services/notifications.js";
import { sharedRealtimeBus } from "./services/realtime-bus.js";

async function runWorker(): Promise<void> {
  loadDatabaseEnv();
  const config = loadConfig();
  const logger = createLogger("smartcampus-worker", config.logLevel);
  const prisma = createDatabaseClientFromEnv();

  const storageService = new FileStorageService({
    adapter: new LocalFileSystemStorage({
      quarantineRoot: config.storage.local.quarantineRoot,
      permanentRoot: config.storage.local.permanentRoot,
    }),
    temporaryTtlHours: config.storage.temporaryTtlHours,
  });
  const pushAdapter = FcmPushNotificationAdapter.fromEnv() ?? new NoopPushNotificationAdapter();
  const aiRouter = new AiRouterService({ prisma });

  const ingestion = new IngestionPipelineService({
    prisma,
    storage: storageService,
    validator: new MagicByteValidationAdapter({ maxUploadBytes: config.storage.maxUploadBytes }),
    analyzer: new HttpAiServiceAdapter({
      baseUrl: config.ai.baseUrl,
      timeoutSeconds: config.ai.timeoutSeconds,
    }),
    aiRouter,
  });

  const dbUrl = process.env["DATABASE_URL"];
  await sharedRealtimeBus.connectDatabase(dbUrl);

  const jobQueue = new JobQueueService({
    databaseUrl: dbUrl,
    logger,
    prisma,
    ingestion,
    pushAdapter,
    realtimeBus: sharedRealtimeBus,
  });

  const started = await jobQueue.start(true);
  if (!started) {
    logger.error("worker failed to start pg-boss (check DATABASE_URL)");
    process.exit(1);
  }
  logger.info("smartcampus worker listening on pg-boss queues");

  const shutdown = async (signal: string) => {
    logger.info("worker shutting down", { signal });
    await jobQueue.stop();
    await sharedRealtimeBus.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void runWorker();
