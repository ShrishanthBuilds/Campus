import { EventEmitter } from "node:events";
import pg from "pg";

export interface RealtimeEventEnvelope<T = unknown> {
  readonly event: string;
  readonly payload: T;
  readonly timestamp: string;
}

const CHANNEL_NAME = "smartcampus_realtime";

/**
 * Process-local realtime event bus with optional PostgreSQL LISTEN/NOTIFY fan-out
 * so multiple API or worker instances deliver live SSE events to connected clients.
 */
export class RealtimeBus {
  private readonly emitter = new EventEmitter();
  private listenerClient: pg.Client | null = null;
  private notifyPool: pg.Pool | null = null;
  private readonly instanceId = Math.random().toString(36).slice(2, 10);

  constructor() {
    this.emitter.setMaxListeners(500);
  }

  async connectDatabase(databaseUrl: string | undefined): Promise<void> {
    if (!databaseUrl || this.listenerClient) return;
    try {
      const client = new pg.Client({ connectionString: databaseUrl });
      client.on("error", () => {
        // Prevent transient Postgres connection resets from crashing the process
        if (this.listenerClient === client) {
          this.listenerClient = null;
        }
      });
      await client.connect();
      client.on("notification", (msg) => {
        if (msg.channel !== CHANNEL_NAME || !msg.payload) return;
        try {
          const parsed = JSON.parse(msg.payload) as {
            origin?: string;
            topic?: string;
            envelope?: RealtimeEventEnvelope;
          };
          if (parsed.origin === this.instanceId || !parsed.topic || !parsed.envelope) return;
          this.emitter.emit(parsed.topic, parsed.envelope);
        } catch {
          // Ignore malformed LISTEN payloads
        }
      });
      try {
        await client.query(`LISTEN ${CHANNEL_NAME}`);
      } catch (err) {
        await client.end().catch(() => {});
        throw err;
      }
      this.listenerClient = client;
      const pool = new pg.Pool({ connectionString: databaseUrl, max: 2, idleTimeoutMillis: 30_000 });
      pool.on("error", () => {
        // Swallow idle pool client errors so transient disconnects never crash the API
      });
      this.notifyPool = pool;
    } catch {
      // Fall back safely to single-instance EventEmitter if Postgres LISTEN is unavailable
      this.listenerClient = null;
    }
  }

  async close(): Promise<void> {
    const client = this.listenerClient;
    this.listenerClient = null;
    const pool = this.notifyPool;
    this.notifyPool = null;
    if (client) {
      await client.end().catch(() => {});
    }
    if (pool) {
      await pool.end().catch(() => {});
    }
  }

  private publish(topic: string, event: string, payload: unknown): void {
    const envelope: RealtimeEventEnvelope = {
      event,
      payload,
      timestamp: new Date().toISOString(),
    };
    this.emitter.emit(topic, envelope);

    if (this.notifyPool) {
      const raw = JSON.stringify({ origin: this.instanceId, topic, envelope });
      if (Buffer.byteLength(raw, "utf8") < 7500) {
        void this.notifyPool.query("SELECT pg_notify($1, $2)", [CHANNEL_NAME, raw]).catch(() => {});
      }
    }
  }

  emitUserEvent(userId: string, event: string, payload: unknown): void {
    this.publish(`user:${userId}`, event, payload);
  }

  emitClassEvent(classId: string, event: string, payload: unknown): void {
    this.publish(`class:${classId}`, event, payload);
  }

  subscribeUser(userId: string, handler: (evt: RealtimeEventEnvelope) => void): () => void {
    const topic = `user:${userId}`;
    this.emitter.on(topic, handler);
    return () => {
      this.emitter.off(topic, handler);
    };
  }

  subscribeClass(classId: string, handler: (evt: RealtimeEventEnvelope) => void): () => void {
    const topic = `class:${classId}`;
    this.emitter.on(topic, handler);
    return () => {
      this.emitter.off(topic, handler);
    };
  }
}

export const sharedRealtimeBus = new RealtimeBus();
