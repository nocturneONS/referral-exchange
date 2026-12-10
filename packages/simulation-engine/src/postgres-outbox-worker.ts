import { randomUUID } from "node:crypto";
import type { PgClient, PgPool } from "./postgres-event-store.js";

export interface OutboxMessage {
  outboxId: string;
  eventId: string;
  topic: string;
  payload: unknown;
  attempts: number;
  leaseToken: string;
}
export interface OutboxDeliveryResult { delivered: boolean; error?: string }
export interface OutboxWorkerOptions {
  batchSize?: number;
  leaseSeconds?: number;
  maxAttempts?: number;
  baseBackoffSeconds?: number;
  maxBackoffSeconds?: number;
  workerId?: string;
}
export interface OutboxHandler {
  deliver(message: OutboxMessage): Promise<void>;
}
interface ClaimedRow {
  outbox_id: string | number | bigint;
  event_id: string;
  topic: string;
  payload: unknown;
  attempts: number;
  lease_token: string;
}

/** At-least-once outbox dispatcher. The handler must be idempotent by eventId. */
export class PostgresOutboxWorker {
  private readonly batchSize: number;
  private readonly leaseSeconds: number;
  private readonly maxAttempts: number;
  private readonly baseBackoffSeconds: number;
  private readonly maxBackoffSeconds: number;
  private readonly workerId: string;

  constructor(private readonly pool: PgPool, private readonly handler: OutboxHandler, options: OutboxWorkerOptions = {}) {
    this.batchSize = options.batchSize ?? 25;
    this.leaseSeconds = options.leaseSeconds ?? 60;
    this.maxAttempts = options.maxAttempts ?? 12;
    this.baseBackoffSeconds = options.baseBackoffSeconds ?? 5;
    this.maxBackoffSeconds = options.maxBackoffSeconds ?? 3600;
    this.workerId = options.workerId ?? randomUUID();
    for (const [name, value] of Object.entries({ batchSize: this.batchSize, leaseSeconds: this.leaseSeconds, maxAttempts: this.maxAttempts, baseBackoffSeconds: this.baseBackoffSeconds, maxBackoffSeconds: this.maxBackoffSeconds })) {
      if (!Number.isInteger(value) || value < 1) throw new Error(name + " must be a positive integer");
    }
    if (this.maxBackoffSeconds < this.baseBackoffSeconds) throw new Error("maxBackoffSeconds must be >= baseBackoffSeconds");
  }

  async claimBatch(): Promise<OutboxMessage[]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Expired leases that exhausted their retry budget become visible dead letters.
      await client.query(
        `UPDATE event_outbox
         SET dead_lettered_at = clock_timestamp(), locked_at = NULL, lease_token = NULL,
             last_error = COALESCE(last_error, 'lease expired after maximum attempts'), locked_by = NULL
         WHERE delivered_at IS NULL AND dead_lettered_at IS NULL
           AND attempts >= $1 AND locked_at < clock_timestamp() - ($2 * interval '1 second')`,
        [this.maxAttempts, this.leaseSeconds],
      );
      const claimed = await client.query<ClaimedRow>(
        `WITH candidates AS (
           SELECT outbox_id
           FROM event_outbox
           WHERE delivered_at IS NULL AND dead_lettered_at IS NULL
             AND available_at <= clock_timestamp()
             AND attempts < $1
             AND (locked_at IS NULL OR locked_at < clock_timestamp() - ($2 * interval '1 second'))
           ORDER BY available_at, outbox_id
           FOR UPDATE SKIP LOCKED
           LIMIT $3
         )
         UPDATE event_outbox o
         SET locked_at = clock_timestamp(), locked_by = $4, lease_token = gen_random_uuid(), attempts = o.attempts + 1
         FROM candidates c
         WHERE o.outbox_id = c.outbox_id
         RETURNING o.outbox_id, o.event_id, o.topic, o.payload, o.attempts, o.lease_token`,
        [this.maxAttempts, this.leaseSeconds, this.batchSize, this.workerId],
      );
      await client.query("COMMIT");
      return claimed.rows.map(row => ({
        outboxId: String(row.outbox_id), eventId: row.event_id, topic: row.topic,
        payload: row.payload, attempts: Number(row.attempts), leaseToken: row.lease_token,
      }));
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async acknowledge(message: Pick<OutboxMessage, "outboxId" | "leaseToken">): Promise<boolean> {
    return this.updateLease(message, `UPDATE event_outbox
      SET delivered_at = clock_timestamp(), locked_at = NULL, locked_by = NULL, lease_token = NULL, last_error = NULL
      WHERE outbox_id = $1 AND lease_token = $2 AND delivered_at IS NULL AND dead_lettered_at IS NULL
      RETURNING outbox_id`);
  }

  async reject(message: OutboxMessage, error: unknown): Promise<"retry_scheduled" | "dead_lettered" | "lease_lost"> {
    // Persist a safe error class only; handler messages can accidentally contain credentials or payload fragments.
    const errorName = error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(error.name) ? error.name : "DeliveryError";
    const messageText = (errorName + ": delivery failed").slice(0, 2000);
    const delay = Math.min(this.maxBackoffSeconds, this.baseBackoffSeconds * (2 ** Math.min(Math.max(message.attempts - 1, 0), 20)));
    const terminal = message.attempts >= this.maxAttempts;
    const client = await this.pool.connect();
    try {
      const result = await client.query<{ outbox_id: string }>(
        `UPDATE event_outbox
         SET last_error = $3, locked_at = NULL, locked_by = NULL, lease_token = NULL,
             available_at = CASE WHEN $4 THEN available_at ELSE clock_timestamp() + ($5 * interval '1 second') END,
             dead_lettered_at = CASE WHEN $4 THEN clock_timestamp() ELSE NULL END
         WHERE outbox_id = $1 AND lease_token = $2 AND delivered_at IS NULL AND dead_lettered_at IS NULL
         RETURNING outbox_id`,
        [message.outboxId, message.leaseToken, messageText, terminal, delay],
      );
      return result.rows.length === 1 ? (terminal ? "dead_lettered" : "retry_scheduled") : "lease_lost";
    } finally {
      client.release();
    }
  }

  async runOnce(): Promise<{ claimed: number; delivered: number; retried: number; deadLettered: number; leaseLost: number }> {
    const messages = await this.claimBatch();
    let delivered = 0, retried = 0, deadLettered = 0, leaseLost = 0;
    for (const message of messages) {
      try {
        await this.handler.deliver(message);
        if (await this.acknowledge(message)) delivered++;
        else leaseLost++;
      } catch (error) {
        const outcome = await this.reject(message, error);
        if (outcome === "retry_scheduled") retried++;
        else if (outcome === "dead_lettered") deadLettered++;
        else leaseLost++;
      }
    }
    return { claimed: messages.length, delivered, retried, deadLettered, leaseLost };
  }

  private async updateLease(message: Pick<OutboxMessage, "outboxId" | "leaseToken">, sql: string): Promise<boolean> {
    const client: PgClient = await this.pool.connect();
    try {
      const result = await client.query<{ outbox_id: string }>(sql, [message.outboxId, message.leaseToken]);
      return result.rows.length === 1;
    } finally {
      client.release();
    }
  }
}
