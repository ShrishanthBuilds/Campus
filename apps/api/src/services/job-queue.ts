import { PgBoss, type Job, type QueueResult } from "pg-boss";
import type { AuthPrincipal } from "@smartcampus/auth";
import type { NotificationTypeDto } from "@smartcampus/contracts";
import type { PrismaClient } from "@smartcampus/database";
import type { Logger } from "../lib/logger.js";
import type { IngestionPipelineService } from "./ingestion.js";
import {
  dispatchNotificationToUsers,
  generateDueEventReminders,
  type PushNotificationAdapter,
} from "./notifications.js";
import { sharedRealtimeBus, type RealtimeBus } from "./realtime-bus.js";

export const QUEUE_NAMES = {
  FILE_INGESTION: "file-ingestion",
  NOTIFICATIONS_FANOUT: "notifications-fanout",
  REMINDERS_TICK: "reminders-tick",
} as const;

export interface FileIngestionJobPayload {
  readonly fileId?: string;
  readonly principal: AuthPrincipal;
  readonly filename: string;
  readonly declaredMimeType: string;
  readonly base64Bytes: string;
  readonly branchId?: string;
  readonly classId?: string;
  readonly skipAiAnalysis?: boolean;
  readonly moduleName?: string;
  readonly generatedName?: string;
  readonly category?: string;
  readonly ipAddress?: string;
}

export interface NotificationsFanoutJobPayload {
  readonly userIds: readonly string[];
  readonly type: NotificationTypeDto;
  readonly title: string;
  readonly body: string;
  readonly branchId?: string | null;
  readonly semesterId?: string | null;
  readonly sectionId?: string | null;
  readonly classId?: string | null;
  readonly eventId?: string | null;
}

export interface JobQueueSummary {
  readonly active: boolean;
  readonly queues: Array<{
    readonly name: string;
    readonly queuedCount: number;
    readonly activeCount: number;
    readonly totalCount: number;
  }>;
  readonly recentJobs: Array<{
    readonly id: string;
    readonly name: string;
    readonly state: string;
    readonly retryCount: number;
    readonly createdOn: string;
    readonly completedOn: string | null;
  }>;
}

export class JobQueueService {
  private boss: PgBoss | null = null;
  private started = false;

  constructor(
    private readonly options: {
      readonly databaseUrl?: string | undefined;
      readonly logger: Logger;
      readonly prisma?: PrismaClient;
      readonly ingestion?: IngestionPipelineService;
      readonly pushAdapter?: PushNotificationAdapter;
      readonly realtimeBus?: RealtimeBus;
    },
  ) {}

  isStarted(): boolean {
    return this.started && this.boss !== null;
  }

  async start(startWorkers = true): Promise<boolean> {
    if (!this.options.databaseUrl) return false;
    if (this.started && this.boss) return true;
    try {
      const boss = new PgBoss({
        connectionString: this.options.databaseUrl,
        schema: "pgboss",
        max: 2,
        superviseIntervalSeconds: 60,
      });
      boss.on("error", (err: Error) => {
        this.options.logger.error("pg-boss error", { reason: err.message });
      });
      await boss.start();
      for (const name of Object.values(QUEUE_NAMES)) {
        await boss.createQueue(name, {
          retryLimit: 3,
          retryDelay: 5,
          retryBackoff: true,
          expireInSeconds: 600,
          deleteAfterSeconds: 24 * 60 * 60,
        });
      }
      this.boss = boss;
      this.started = true;
      if (startWorkers) {
        await this.registerWorkers();
      }
      this.options.logger.info("pg-boss started", { workers: startWorkers });
      return true;
    } catch (err) {
      this.options.logger.warn("pg-boss failed to start; falling back to inline execution", {
        reason: err instanceof Error ? err.message : "unknown error",
      });
      this.boss = null;
      this.started = false;
      return false;
    }
  }

  async stop(): Promise<void> {
    const boss = this.boss;
    this.boss = null;
    this.started = false;
    if (boss) {
      await boss.stop({ graceful: true, timeout: 5000 }).catch(() => {});
    }
  }

  async enqueueFileIngestion(payload: FileIngestionJobPayload): Promise<string | null> {
    if (!this.boss || !this.started) return null;
    return this.boss.send(QUEUE_NAMES.FILE_INGESTION, payload, {
      retryLimit: 3,
      retryDelay: 5,
      retryBackoff: true,
    });
  }

  async enqueueNotificationsFanout(payload: NotificationsFanoutJobPayload): Promise<string | null> {
    if (!this.boss || !this.started) return null;
    return this.boss.send(QUEUE_NAMES.NOTIFICATIONS_FANOUT, payload, {
      retryLimit: 3,
      retryDelay: 3,
      retryBackoff: true,
    });
  }

  async registerWorkers(): Promise<void> {
    if (!this.boss) return;
    const bus = this.options.realtimeBus ?? sharedRealtimeBus;

    if (this.options.ingestion && this.options.prisma) {
      const ingestion = this.options.ingestion;
      const prisma = this.options.prisma;
      await this.boss.work<FileIngestionJobPayload>(
        QUEUE_NAMES.FILE_INGESTION,
        { localConcurrency: 1, batchSize: 1, pollingIntervalSeconds: 3 },
        async (jobs: Job<FileIngestionJobPayload>[]) => {
          for (const job of jobs) {
            const d = job.data;
            bus.emitUserEvent(d.principal.userId, "file.status", {
              jobId: job.id,
              filename: d.filename,
              status: "processing",
              classId: d.classId ?? null,
            });
            try {
              const bytes = Buffer.from(d.base64Bytes, "base64");
              const outcome = await ingestion.ingest(
                d.principal,
                {
                  filename: d.filename,
                  declaredMimeType: d.declaredMimeType,
                  bytes,
                },
                {
                  ...(d.skipAiAnalysis ? { skipAiAnalysis: true } : {}),
                  ...(d.branchId ? { branchId: d.branchId } : {}),
                  ...(d.moduleName ? { moduleName: d.moduleName } : {}),
                  ...(d.generatedName ? { generatedName: d.generatedName } : {}),
                  ...(d.category ? { category: d.category } : {}),
                  ...(d.ipAddress ? { ipAddress: d.ipAddress } : {}),
                },
              );
              if (d.classId && outcome.file?.id) {
                await prisma.file.update({
                  where: { id: outcome.file.id },
                  data: { classId: d.classId },
                });
              }
              const eventPayload = {
                jobId: job.id,
                filename: d.filename,
                status: outcome.outcome,
                fileId: outcome.file?.id ?? null,
                classId: d.classId ?? null,
              };
              bus.emitUserEvent(d.principal.userId, "file.status", eventPayload);
              if (d.classId) {
                bus.emitClassEvent(d.classId, "file.status", eventPayload);
              }
            } catch (err) {
              bus.emitUserEvent(d.principal.userId, "file.status", {
                jobId: job.id,
                filename: d.filename,
                status: "failed",
                error: err instanceof Error ? err.message : "Processing failed",
                classId: d.classId ?? null,
              });
              throw err;
            }
          }
        },
      );
    }

    if (this.options.prisma && this.options.pushAdapter) {
      const prisma = this.options.prisma;
      const pushAdapter = this.options.pushAdapter;
      await this.boss.work<NotificationsFanoutJobPayload>(
        QUEUE_NAMES.NOTIFICATIONS_FANOUT,
        { localConcurrency: 1, batchSize: 2, pollingIntervalSeconds: 3 },
        async (jobs: Job<NotificationsFanoutJobPayload>[]) => {
          for (const job of jobs) {
            await dispatchNotificationToUsers(prisma, pushAdapter, job.data);
          }
        },
      );

      await this.boss.work(
        QUEUE_NAMES.REMINDERS_TICK,
        { localConcurrency: 1, batchSize: 1, pollingIntervalSeconds: 30 },
        async () => {
          await generateDueEventReminders(prisma, pushAdapter);
        },
      );
      await this.boss.schedule(QUEUE_NAMES.REMINDERS_TICK, "* * * * *", {});
    }
  }

  async getSummary(): Promise<JobQueueSummary> {
    if (!this.boss || !this.started) {
      return { active: false, queues: [], recentJobs: [] };
    }
    const queueNames = Object.values(QUEUE_NAMES);
    const queuesRaw: QueueResult[] = await this.boss.getQueues(queueNames).catch(() => []);
    const jobsPerQueue = await Promise.all(
      queueNames.map((name) => this.boss!.findJobs(name, { limit: 50 }).catch(() => [])),
    );
    const recentJobs = jobsPerQueue
      .flat()
      .sort((a, b) => b.createdOn.getTime() - a.createdOn.getTime())
      .slice(0, 50)
      .map((j) => ({
        id: j.id,
        name: j.name,
        state: j.state,
        retryCount: j.retryCount,
        createdOn: j.createdOn.toISOString(),
        completedOn: j.completedOn ? j.completedOn.toISOString() : null,
      }));

    return {
      active: true,
      queues: queuesRaw.map((q) => ({
        name: q.name,
        queuedCount: q.queuedCount,
        activeCount: q.activeCount,
        totalCount: q.totalCount,
      })),
      recentJobs,
    };
  }

  async retryJob(queueName: string, jobId: string): Promise<void> {
    if (!this.boss || !this.started) {
      throw new Error("Job queue is not running");
    }
    await this.boss.retry(queueName, jobId);
  }
}
