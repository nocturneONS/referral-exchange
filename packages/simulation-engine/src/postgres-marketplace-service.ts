import { createHash } from "node:crypto";
import type { PgClient, PgPool } from "./postgres-event-store.js";
import { calculateIpCoAccessRisk, DEFAULT_IP_RISK_THRESHOLDS, type IpRiskThresholds } from "./abuse-risk.js";

export interface MarketplaceServiceOptions {
  pool: PgPool;
  /** Pre-provisioned platform source with explicit event-type permissions. */
  platformSourceId: string;
}

export interface CreateOfferInput {
  actorAccountId: string;
  idempotencyKey: string;
  programId: string;
  marketVariantId?: string;
  title: string;
  description?: string;
  rewardSummary?: string;
  /** Ciphertext produced by the application encryption layer; plaintext is never accepted. */
  referralUrlCiphertext?: Buffer;
  referralCodeCiphertext?: Buffer;
  encryptionKeyRef?: string;
}


export interface UpdateOfferInput {
  actorAccountId: string;
  idempotencyKey: string;
  entityId: string;
  title?: string;
  description?: string;
  rewardSummary?: string;
}

export interface MarketplaceCommandInput {
  actorAccountId: string;
  idempotencyKey: string;
  entityId: string;
}

export interface VerifyProviderAttributionInput extends MarketplaceCommandInput {
  providerSourceId: string;
  providerKey: string;
  providerReference: string;
  evidenceEventId: string;
}

interface IdempotencyRow {
  request_fingerprint: Buffer;
  command_type: string;
  result_entity_type: "offer" | "exchange";
  result_entity_id: string | null;
}

const sha256 = (value: string): Buffer => createHash("sha256").update(value).digest();
function nonblank(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || !value.trim()) throw new Error(field + " is required");
}
const uuid = (value: string, field: string): void => {
  nonblank(value, field);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(field + " must be a UUID");
  }
};

async function appendPlatformEvent(
  client: PgClient,
  sourceId: string,
  input: { subjectId: string; actorId?: string; eventType: string; idempotencyKey: string; details?: Record<string, unknown> },
): Promise<void> {
  const occurredAt = new Date().toISOString();
  const sourceRecordId = "marketplace:" + input.subjectId + ":" + input.eventType + ":" + input.idempotencyKey;
  const payloadDigest = sha256(JSON.stringify(input.details ?? {})).toString("hex");
  const canonical = JSON.stringify({
    subjectId: input.subjectId,
    actorId: input.actorId ?? null,
    eventType: input.eventType,
    eventVersion: 1,
    occurredAt,
    source: "platform",
    sourceId,
    sourceRecordId,
    derivedFromEventIds: [],
    correctsEventId: null,
    payloadDigest,
  });
  const fingerprint = sha256(canonical);
  const inserted = await client.query<{ event_id: string }>(
    `INSERT INTO event_ledger
      (subject_id, actor_id, event_type, event_version, evidence_domain, source, source_id,
       source_record_id, idempotency_key, content_fingerprint, payload_digest, occurred_at, schema_version)
     SELECT $1, $2, et.event_type, et.event_version, et.evidence_domain, 'platform', es.source_id,
            $5, $6, $7, $8, $9::timestamptz, 1
     FROM evidence_source_registry es
     JOIN evidence_source_event_permissions perm ON perm.source_id = es.source_id
     JOIN event_type_registry et ON et.event_type = perm.event_type AND et.event_version = perm.event_version
     WHERE es.source_id = $3 AND es.source_type = 'platform' AND es.active = true
       AND perm.event_type = $4 AND perm.event_version = 1 AND et.active = true
     ON CONFLICT DO NOTHING
     RETURNING event_id`,
    [input.subjectId, input.actorId ?? null, sourceId, input.eventType, sourceRecordId,
      input.idempotencyKey, fingerprint, payloadDigest, occurredAt],
  );
  let eventId = inserted.rows[0]?.event_id;
  if (!eventId) {
    const existing = await client.query<{ event_id: string; content_fingerprint: Buffer }>(
      `SELECT event_id, content_fingerprint FROM event_ledger
       WHERE source_id = $1 AND (idempotency_key = $2 OR source_record_id = $3)`,
      [sourceId, input.idempotencyKey, sourceRecordId],
    );
    if (existing.rows.length !== 1 || !Buffer.from(existing.rows[0]!.content_fingerprint).equals(fingerprint)) {
      throw new Error("Platform event source is not permitted or event idempotency conflict has different content");
    }
    eventId = existing.rows[0]!.event_id;
  } else {
    await client.query(
      "INSERT INTO event_outbox (event_id, topic, payload) VALUES ($1::uuid, $2, $3::jsonb)",
      [eventId, "trust.event.recorded", JSON.stringify({
        eventId, subjectId: input.subjectId, sourceId, eventType: input.eventType, eventVersion: 1,
      })],
    );
  }
}

export class PostgresMarketplaceService {
  constructor(private readonly options: MarketplaceServiceOptions) {
    nonblank(options.platformSourceId, "platformSourceId");
  }

  private async command(
    actorAccountId: string,
    idempotencyKey: string,
    commandType: string,
    resultType: "offer" | "exchange",
    request: Record<string, unknown>,
    operation: (client: PgClient) => Promise<{ id: string; event: { subjectId: string; actorId?: string; eventType: string; details?: Record<string, unknown> } }>,
  ): Promise<string> {
    uuid(actorAccountId, "actorAccountId");
    nonblank(idempotencyKey, "idempotencyKey");
    if (idempotencyKey.trim().length < 8 || idempotencyKey.length > 200) throw new Error("idempotencyKey must be 8–200 characters");
    const fingerprint = sha256(JSON.stringify({ commandType, request }));
    const client = await this.options.pool.connect();
    let inTransaction = false;
    try {
      await client.query("BEGIN");
      inTransaction = true;
      const inserted = await client.query(
        `INSERT INTO marketplace_command_idempotency
          (actor_account_id, idempotency_key, command_type, request_fingerprint, result_entity_type)
         VALUES ($1::uuid, $2, $3, $4, $5)
         ON CONFLICT (actor_account_id, idempotency_key) DO NOTHING`,
        [actorAccountId, idempotencyKey, commandType, fingerprint, resultType],
      );
      const prior = await client.query<IdempotencyRow>(
        `SELECT request_fingerprint, command_type, result_entity_type, result_entity_id
         FROM marketplace_command_idempotency
         WHERE actor_account_id = $1::uuid AND idempotency_key = $2
         FOR UPDATE`,
        [actorAccountId, idempotencyKey],
      );
      const record = prior.rows[0];
      if (!record) throw new Error("Could not establish command idempotency record");
      if (record.command_type !== commandType || record.result_entity_type !== resultType ||
          !Buffer.from(record.request_fingerprint).equals(fingerprint)) {
        throw new Error("Idempotency key reused for a different marketplace command or payload");
      }
      if (record.result_entity_id) {
        await client.query("COMMIT");
        inTransaction = false;
        return record.result_entity_id;
      }
      const actor = await client.query("SELECT 1 FROM accounts WHERE account_id = $1::uuid AND account_status = 'active'", [actorAccountId]);
      if (actor.rows.length !== 1) throw new Error("An active account is required to perform marketplace commands");
      if (inserted.rowCount === 0) throw new Error("Marketplace command is incomplete; manual integrity review required");

      const result = await operation(client);
      await appendPlatformEvent(client, this.options.platformSourceId, {
        ...result.event,
        idempotencyKey: "marketplace-event:" + result.event.subjectId + ":" + idempotencyKey,
      });
      await client.query(
        `UPDATE marketplace_command_idempotency SET result_entity_id = $3::uuid
         WHERE actor_account_id = $1::uuid AND idempotency_key = $2`,
        [actorAccountId, idempotencyKey, result.id],
      );
      await client.query("COMMIT");
      inTransaction = false;
      return result.id;
    } catch (error) {
      if (inTransaction) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
      }
      throw error;
    } finally {
      client.release();
    }
  }


  /**
   * Provision an internal account from an already-verified authentication-provider subject.
   * The caller must verify the provider token/session before invoking this method.
   * Repeated provisioning for the same provider subject returns the existing account unchanged.
   */
  async provisionAccount(input: {
    authProvider: string;
    verifiedSubjectId: string;
    handle: string;
    displayName: string;
  }): Promise<string> {
    nonblank(input.authProvider, "authProvider");
    nonblank(input.verifiedSubjectId, "verifiedSubjectId");
    nonblank(input.handle, "handle");
    nonblank(input.displayName, "displayName");
    if (input.authProvider.length > 80 || input.verifiedSubjectId.length > 255) {
      throw new Error("Authentication provider or subject identifier exceeds its maximum length");
    }
    const handle = input.handle.trim().toLowerCase();
    const displayName = input.displayName.trim();
    if (!/^[a-z0-9][a-z0-9_-]{2,29}$/.test(handle)) throw new Error("handle must be 3–30 lowercase letters, digits, underscores or hyphens");
    if (displayName.length < 1 || displayName.length > 80) throw new Error("displayName must be 1–80 characters");

    const client = await this.options.pool.connect();
    let inTransaction = false;
    try {
      await client.query("BEGIN");
      inTransaction = true;
      const inserted = await client.query<{ account_id: string }>(
        `INSERT INTO accounts (auth_provider, auth_subject_id, handle_normalized, display_name)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING
         RETURNING account_id`,
        [input.authProvider, input.verifiedSubjectId, handle, displayName],
      );
      if (!inserted.rows[0]) {
        const existing = await client.query<{ account_id: string }>(
          "SELECT account_id FROM accounts WHERE auth_provider = $1 AND auth_subject_id = $2",
          [input.authProvider, input.verifiedSubjectId],
        );
        if (!existing.rows[0]) throw new Error("Handle is unavailable");
        await client.query("COMMIT");
        inTransaction = false;
        return existing.rows[0].account_id;
      }
      const accountId = inserted.rows[0].account_id;
      const key = "account-provision:" + sha256(input.authProvider + ":" + input.verifiedSubjectId).toString("hex");
      await appendPlatformEvent(client, this.options.platformSourceId, {
        subjectId: accountId,
        eventType: "account.created",
        idempotencyKey: key,
        details: { accountId, authProvider: input.authProvider },
      });
      await client.query("COMMIT");
      inTransaction = false;
      return accountId;
    } catch (error) {
      if (inTransaction) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async createOffer(input: CreateOfferInput): Promise<string> {
    uuid(input.programId, "programId");
    nonblank(input.title, "title");
    if (input.title.trim().length < 3 || input.title.length > 120) throw new Error("title must be 3–120 characters");
    if ((input.description?.length ?? 0) > 4000 || (input.rewardSummary?.length ?? 0) > 500) {
      throw new Error("Offer description or reward summary exceeds its maximum length");
    }
    if ((input.referralUrlCiphertext || input.referralCodeCiphertext) && !input.encryptionKeyRef?.trim()) {
      throw new Error("encryptionKeyRef is required when encrypted referral data is supplied");
    }
    if (input.encryptionKeyRef && !input.referralUrlCiphertext && !input.referralCodeCiphertext) {
      throw new Error("encryptionKeyRef cannot be supplied without encrypted referral data");
    }
    return this.command(input.actorAccountId, input.idempotencyKey, "create_offer", "offer", {
      programId: input.programId, marketVariantId: input.marketVariantId ?? null, title: input.title.trim(), description: input.description ?? "",
      rewardSummary: input.rewardSummary ?? "", referralUrlCiphertext: input.referralUrlCiphertext ?? null,
      referralCodeCiphertext: input.referralCodeCiphertext ?? null, encryptionKeyRef: input.encryptionKeyRef ?? null,
    }, async client => {
      const result = input.marketVariantId
        ? await client.query<{ offer_id: string }>(
          `INSERT INTO referral_offers (owner_account_id, program_id, market_variant_id, title, description, reward_summary, referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref)
           SELECT a.account_id, p.program_id, mv.variant_id, $4, $5, $6, $7, $8, $9
           FROM accounts a
           JOIN referral_programs p ON p.program_id = $2::uuid AND p.program_status = 'active'
           JOIN referral_providers provider ON provider.provider_id = p.provider_id AND provider.status = 'active'
           JOIN program_market_variants mv ON mv.program_id = p.program_id AND mv.variant_id = $3::uuid AND mv.status = 'active'
           WHERE a.account_id = $1::uuid AND a.account_status = 'active'
           RETURNING offer_id`,
          [input.actorAccountId, input.programId, input.marketVariantId, input.title.trim(), input.description ?? "", input.rewardSummary ?? "", input.referralUrlCiphertext ?? null, input.referralCodeCiphertext ?? null, input.encryptionKeyRef ?? null],
        )
        : await client.query<{ offer_id: string }>(
          `INSERT INTO referral_offers (owner_account_id, program_id, title, description, reward_summary, referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref)
           SELECT a.account_id, p.program_id, $3, $4, $5, $6, $7, $8
           FROM accounts a CROSS JOIN referral_programs p
           WHERE a.account_id = $1::uuid AND a.account_status = 'active'
             AND p.program_id = $2::uuid AND p.program_status = 'active'
           RETURNING offer_id`,
          [input.actorAccountId, input.programId, input.title.trim(), input.description ?? "", input.rewardSummary ?? "", input.referralUrlCiphertext ?? null, input.referralCodeCiphertext ?? null, input.encryptionKeyRef ?? null],
        );
      if (!result.rows[0]) throw new Error("Active account and active referral program are required");
      return { id: result.rows[0].offer_id, event: {
        subjectId: input.actorAccountId, actorId: input.actorAccountId,
        eventType: "referral_offer.created", details: { offerId: result.rows[0].offer_id, programId: input.programId, hasEncryptedReferralSecret: Boolean(input.referralUrlCiphertext || input.referralCodeCiphertext) },
      } };
    });
  }


  async updateOffer(input: UpdateOfferInput): Promise<string> {
    uuid(input.entityId, "offerId");
    const hasChanges = input.title !== undefined || input.description !== undefined || input.rewardSummary !== undefined;
    if (!hasChanges) throw new Error("At least one editable offer field is required");
    if (input.title !== undefined && (input.title.trim().length < 3 || input.title.length > 120)) {
      throw new Error("title must be 3–120 characters");
    }
    if (input.description !== undefined && input.description.length > 4000) {
      throw new Error("description must be at most 4000 characters");
    }
    if (input.rewardSummary !== undefined && input.rewardSummary.length > 500) {
      throw new Error("rewardSummary must be at most 500 characters");
    }
    return this.command(input.actorAccountId, input.idempotencyKey, "update_offer", "offer", {
      offerId: input.entityId, title: input.title ?? null,
      description: input.description ?? null, rewardSummary: input.rewardSummary ?? null,
    }, async client => {
      const result = await client.query<{ offer_id: string }>(
        `UPDATE referral_offers
         SET title = COALESCE($3, title),
             description = COALESCE($4, description),
             reward_summary = COALESCE($5, reward_summary),
             updated_at = clock_timestamp()
         WHERE offer_id = $1::uuid AND owner_account_id = $2::uuid
           AND offer_status IN ('draft', 'active', 'paused')
         RETURNING offer_id`,
        [input.entityId, input.actorAccountId, input.title?.trim() ?? null,
          input.description ?? null, input.rewardSummary ?? null],
      );
      if (!result.rows[0]) throw new Error("Offer not found, not owned by actor, or closed");
      return { id: input.entityId, event: {
        subjectId: input.actorAccountId, actorId: input.actorAccountId,
        eventType: "referral_offer.updated", details: {
          offerId: input.entityId,
          changedFields: [
            ...(input.title !== undefined ? ["title"] : []),
            ...(input.description !== undefined ? ["description"] : []),
            ...(input.rewardSummary !== undefined ? ["rewardSummary"] : []),
          ],
        },
      } };
    });
  }

  async publishOffer(input: MarketplaceCommandInput): Promise<string> {
    uuid(input.entityId, "offerId");
    return this.command(input.actorAccountId, input.idempotencyKey, "publish_offer", "offer",
      { offerId: input.entityId }, async client => {
        const result = await client.query<{ owner_account_id: string }>(
          `UPDATE referral_offers o SET offer_status = 'active', published_at = COALESCE(published_at, clock_timestamp()),
             updated_at = clock_timestamp()
           FROM referral_programs p
           WHERE o.offer_id = $1::uuid AND o.owner_account_id = $2::uuid
             AND o.program_id = p.program_id AND p.program_status = 'active'
             AND EXISTS (SELECT 1 FROM referral_providers rp WHERE rp.provider_id = p.provider_id AND rp.status = 'active')
             AND EXISTS (SELECT 1 FROM program_market_variants mv WHERE mv.program_id = p.program_id
                         AND mv.variant_id = o.market_variant_id AND mv.status = 'active')
             AND o.has_referral_secret = true
             AND o.offer_status IN ('draft', 'paused')
           RETURNING owner_account_id`,
          [input.entityId, input.actorAccountId],
        );
        if (!result.rows[0]) throw new Error("Offer not found, not owned by actor, or cannot be published from its current status");
        return { id: input.entityId, event: {
          subjectId: input.actorAccountId, actorId: input.actorAccountId,
          eventType: "referral_offer.published", details: { offerId: input.entityId },
        } };
      });
  }

  async requestExchange(input: MarketplaceCommandInput): Promise<string> {
    uuid(input.entityId, "offerId");
    return this.command(input.actorAccountId, input.idempotencyKey, "request_exchange", "exchange",
      { offerId: input.entityId }, async client => {
        const result = await client.query<{ exchange_id: string }>(
          `INSERT INTO exchanges (offer_id, owner_account_id, requester_account_id)
           SELECT o.offer_id, o.owner_account_id, requester.account_id
           FROM referral_offers o
           JOIN accounts owner ON owner.account_id = o.owner_account_id AND owner.account_status = 'active'
           JOIN accounts requester ON requester.account_id = $2::uuid AND requester.account_status = 'active'
           WHERE o.offer_id = $1::uuid AND o.offer_status = 'active'
             AND o.owner_account_id <> requester.account_id
              AND (
                NOT EXISTS (
                  SELECT 1 FROM marketplace_listings listing
                  WHERE listing.legacy_offer_id=o.offer_id
                    AND listing.listing_status='active'
                    AND listing.matching_mode='wanted_providers'
                )
                OR EXISTS (
                  SELECT 1
                  FROM marketplace_listings listing
                  JOIN marketplace_listing_wanted_providers wanted ON wanted.listing_id=listing.listing_id
                  JOIN account_referral_provider_memberships mine
                    ON mine.provider_id=wanted.provider_id AND mine.account_id=requester.account_id
                  WHERE listing.legacy_offer_id=o.offer_id
                    AND listing.listing_status='active'
                    AND listing.matching_mode='wanted_providers'
                )
              )
            AND (
                NOT EXISTS (
                  SELECT 1 FROM marketplace_listings listing
                  WHERE listing.legacy_offer_id=o.offer_id
                    AND listing.listing_status='active'
                    AND listing.matching_mode='wanted_providers'
                )
                OR EXISTS (
                  SELECT 1
                  FROM marketplace_listings listing
                  JOIN marketplace_listing_wanted_providers wanted ON wanted.listing_id=listing.listing_id
                  JOIN account_referral_provider_memberships mine
                    ON mine.provider_id=wanted.provider_id AND mine.account_id=requester.account_id
                  WHERE listing.legacy_offer_id=o.offer_id
                    AND listing.listing_status='active'
                    AND listing.matching_mode='wanted_providers'
                )
              )
            RETURNING exchange_id`,
          [input.entityId, input.actorAccountId],
        );
        if (!result.rows[0]) throw new Error("Active offer and two distinct active accounts are required");
        return { id: result.rows[0].exchange_id, event: {
          subjectId: input.actorAccountId, actorId: input.actorAccountId,
          eventType: "exchange.requested", details: { exchangeId: result.rows[0].exchange_id, offerId: input.entityId },
        } };
      });
  }

  async acceptExchange(input: MarketplaceCommandInput): Promise<string> {
    return this.transition(input, "accept_exchange", "accepted", ["requested"], "exchange.accepted", "owner");
  }

  async startExchange(input: MarketplaceCommandInput): Promise<string> {
    return this.transition(input, "start_exchange", "in_progress", ["accepted"], "exchange.started", "participant");
  }

  async confirmExchangeCompletion(input: MarketplaceCommandInput): Promise<string> {
    uuid(input.entityId, "exchangeId");
    return this.command(input.actorAccountId, input.idempotencyKey, "confirm_exchange_completion", "exchange",
      { exchangeId: input.entityId }, async client => {
        const selected = await client.query<{
          owner_account_id: string; requester_account_id: string; exchange_status: string;
          owner_completion_confirmed_at: Date | string | null;
          requester_completion_confirmed_at: Date | string | null;
        }>(
          `SELECT owner_account_id, requester_account_id, exchange_status,
                  owner_completion_confirmed_at, requester_completion_confirmed_at
           FROM exchanges
           WHERE exchange_id = $1::uuid
             AND (owner_account_id = $2::uuid OR requester_account_id = $2::uuid)
           FOR UPDATE`,
          [input.entityId, input.actorAccountId],
        );
        const row = selected.rows[0];
        if (!row || ![row.owner_account_id, row.requester_account_id].includes(input.actorAccountId)) {
          throw new Error("Exchange not found or actor is not a participant");
        }
        if (row.exchange_status !== "in_progress") {
          throw new Error("Only an in-progress exchange can be completion-confirmed");
        }
        const isOwner = row.owner_account_id === input.actorAccountId;
        const alreadyConfirmed = isOwner ? row.owner_completion_confirmed_at : row.requester_completion_confirmed_at;
        if (alreadyConfirmed) throw new Error("This participant has already confirmed completion");
        const ownerConfirmed = isOwner || Boolean(row.owner_completion_confirmed_at);
        const requesterConfirmed = !isOwner || Boolean(row.requester_completion_confirmed_at);
        const completed = ownerConfirmed && requesterConfirmed;
        await client.query(
          `UPDATE exchanges
           SET owner_completion_confirmed_at = CASE WHEN $2::boolean THEN COALESCE(owner_completion_confirmed_at, clock_timestamp()) ELSE owner_completion_confirmed_at END,
               requester_completion_confirmed_at = CASE WHEN $3::boolean THEN COALESCE(requester_completion_confirmed_at, clock_timestamp()) ELSE requester_completion_confirmed_at END,
               exchange_status = CASE WHEN $4::boolean THEN 'completed' ELSE exchange_status END
           WHERE exchange_id = $1::uuid
             AND (owner_account_id = $5::uuid OR requester_account_id = $5::uuid)`,
          [input.entityId, isOwner, !isOwner, completed, input.actorAccountId],
        );
        return { id: input.entityId, event: {
          subjectId: input.actorAccountId, actorId: input.actorAccountId,
          eventType: completed ? "exchange.completed" : "exchange.completion_confirmed",
          details: { exchangeId: input.entityId, participantRole: isOwner ? "owner" : "requester", bothConfirmed: completed },
        } };
      });
  }

  async cancelExchange(input: MarketplaceCommandInput): Promise<string> {
    return this.transition(input, "cancel_exchange", "cancelled", ["requested", "accepted", "in_progress", "disputed"], "exchange.cancelled", "participant");
  }

  async disputeExchange(input: MarketplaceCommandInput): Promise<string> {
    return this.transition(input, "dispute_exchange", "disputed", ["in_progress", "completed"], "exchange.disputed", "participant");
  }

  private async transition(
    input: MarketplaceCommandInput,
    commandType: string,
    nextStatus: string,
    fromStatuses: string[],
    eventType: string,
    permission: "owner" | "participant",
  ): Promise<string> {
    uuid(input.entityId, "exchangeId");
    return this.command(input.actorAccountId, input.idempotencyKey, commandType, "exchange",
      { exchangeId: input.entityId }, async client => {
        const ownership = permission === "owner" ? "owner_account_id = $2::uuid" :
          "(owner_account_id = $2::uuid OR requester_account_id = $2::uuid)";
        const completionGuard = commandType === "cancel_exchange"
          ? "AND owner_completion_confirmed_at IS NULL AND requester_completion_confirmed_at IS NULL"
          : "";
        const result = await client.query<{ owner_account_id: string; requester_account_id: string }>(
          `UPDATE exchanges SET exchange_status = $3
           WHERE exchange_id = $1::uuid AND ${ownership}
             AND exchange_status = ANY($4::text[]) ${completionGuard}
           RETURNING owner_account_id, requester_account_id`,
          [input.entityId, input.actorAccountId, nextStatus, fromStatuses],
        );
        if (!result.rows[0]) throw new Error("Exchange not found, actor lacks permission, or transition is not allowed");
        return { id: input.entityId, event: {
          subjectId: input.actorAccountId, actorId: input.actorAccountId,
          eventType, details: { exchangeId: input.entityId, status: nextStatus },
        } };
      });
  }


  async pauseOffer(input: MarketplaceCommandInput): Promise<string> {
    uuid(input.entityId, "offerId");
    return this.command(input.actorAccountId, input.idempotencyKey, "pause_offer", "offer",
      { offerId: input.entityId }, async client => {
        const result = await client.query<{ offer_id: string }>(
          `UPDATE referral_offers
           SET offer_status = 'paused', updated_at = clock_timestamp()
           WHERE offer_id = $1::uuid AND owner_account_id = $2::uuid
             AND offer_status = 'active'
           RETURNING offer_id`,
          [input.entityId, input.actorAccountId],
        );
        if (!result.rows[0]) throw new Error("Offer not found, not owned by actor, or not active");
        return { id: input.entityId, event: {
          subjectId: input.actorAccountId, actorId: input.actorAccountId,
          eventType: "referral_offer.paused", details: { offerId: input.entityId },
        } };
      });
  }

  async closeOffer(input: MarketplaceCommandInput): Promise<string> {
    uuid(input.entityId, "offerId");
    return this.command(input.actorAccountId, input.idempotencyKey, "close_offer", "offer",
      { offerId: input.entityId }, async client => {
        const result = await client.query<{ offer_id: string }>(
          `UPDATE referral_offers
           SET offer_status = 'closed', closed_at = clock_timestamp(), updated_at = clock_timestamp()
           WHERE offer_id = $1::uuid AND owner_account_id = $2::uuid
             AND offer_status IN ('draft', 'active', 'paused')
           RETURNING offer_id`,
          [input.entityId, input.actorAccountId],
        );
        if (!result.rows[0]) throw new Error("Offer not found, not owned by actor, or already closed");
        return { id: input.entityId, event: {
          subjectId: input.actorAccountId, actorId: input.actorAccountId,
          eventType: "referral_offer.closed", details: { offerId: input.entityId },
        } };
      });
  }


  async listActiveOffers(input: { programId?: string; viewerAccountId?: string; limit?: number; offset?: number } = {}): Promise<Array<{
    offerId: string; title: string; description: string; rewardSummary: string;
    programId: string; programName: string; providerKey: string; ownerHandle: string;
    createdAt: string; publishedAt: string; matchingMode: string; wantedProviderIds: string[]; matchingMode: string; wantedProviderIds: string[];
  }>> {
    const limit = Math.max(1, Math.min(50, Math.trunc(input.limit ?? 20)));
    const offset = Math.max(0, Math.min(10_000, Math.trunc(input.offset ?? 0)));
    if (input.programId) uuid(input.programId, "programId");
    if (input.viewerAccountId) uuid(input.viewerAccountId, "viewerAccountId");
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        offer_id: string; title: string; description: string; reward_summary: string;
        program_id: string; program_name: string; provider_key: string; owner_handle: string;
        created_at: Date | string; published_at: Date | string;
        matching_mode: string | null; wanted_provider_ids: string[];
        matching_mode: string | null; wanted_provider_ids: string[];
      }>(
        `SELECT o.offer_id, o.title, o.description, o.reward_summary, p.program_id,
                p.program_name, p.provider_key, a.handle_normalized AS owner_handle,
                o.created_at, o.published_at,
                 COALESCE(listing.matching_mode,'open_to_proposals') AS matching_mode,
                 COALESCE(ARRAY(
                   SELECT wanted.provider_id::text FROM marketplace_listing_wanted_providers wanted
                   WHERE wanted.listing_id=listing.listing_id ORDER BY wanted.provider_id
                 ), ARRAY[]::text[]) AS wanted_provider_ids,
                 COALESCE(listing.matching_mode,'open_to_proposals') AS matching_mode,
                 COALESCE(ARRAY(
                   SELECT wanted.provider_id::text FROM marketplace_listing_wanted_providers wanted
                   WHERE wanted.listing_id=listing.listing_id ORDER BY wanted.provider_id
                 ), ARRAY[]::text[]) AS wanted_provider_ids
          FROM referral_offers o
         JOIN referral_programs p ON p.program_id = o.program_id AND p.program_status = 'active'
         JOIN referral_providers provider ON provider.provider_id = p.provider_id AND provider.status = 'active'
         JOIN program_market_variants mv ON mv.program_id = p.program_id
           AND mv.variant_id = o.market_variant_id AND mv.status = 'active'
         JOIN accounts a ON a.account_id = o.owner_account_id AND a.account_status = 'active'
          LEFT JOIN marketplace_listings listing
            ON listing.legacy_offer_id=o.offer_id AND listing.listing_status='active'
          WHERE o.offer_status = 'active' AND ($1::uuid IS NULL OR o.program_id = $1::uuid)
           AND ($4::uuid IS NULL OR NOT EXISTS (
             SELECT 1 FROM account_referral_provider_memberships mine
             WHERE mine.account_id = $4::uuid AND mine.provider_id = provider.provider_id
           ))
         ORDER BY o.published_at DESC, o.offer_id
         LIMIT $2 OFFSET $3`,
        [input.programId ?? null, limit, offset, input.viewerAccountId ?? null],
      );
      return result.rows.map(row => ({
        offerId: row.offer_id, title: row.title, description: row.description,
        rewardSummary: row.reward_summary, programId: row.program_id,
        programName: row.program_name, providerKey: row.provider_key,
        ownerHandle: row.owner_handle, createdAt: new Date(row.created_at).toISOString(),
        publishedAt: new Date(row.published_at).toISOString(),
        matchingMode: row.matching_mode || 'open_to_proposals',
        wantedProviderIds: row.wanted_provider_ids || [],
        matchingMode: row.matching_mode || "open_to_proposals",
        wantedProviderIds: row.wanted_provider_ids || [],
      }));
    } finally { client.release(); }
  }

  async listMyOffers(input: { accountId: string; limit?: number; offset?: number }): Promise<Array<{
    offerId: string; title: string; description: string; rewardSummary: string;
    programId: string; programName: string; providerKey: string; offerStatus: string;
    createdAt: string; updatedAt: string; publishedAt: string | null; closedAt: string | null;
  }>> {
    uuid(input.accountId, "accountId");
    const limit = Math.max(1, Math.min(50, Math.trunc(input.limit ?? 20)));
    const offset = Math.max(0, Math.min(10_000, Math.trunc(input.offset ?? 0)));
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        offer_id: string; title: string; description: string; reward_summary: string;
        program_id: string; program_name: string; provider_key: string; offer_status: string;
        created_at: Date | string; updated_at: Date | string;
        published_at: Date | string | null; closed_at: Date | string | null;
      }>(
        `SELECT o.offer_id, o.title, o.description, o.reward_summary, p.program_id,
                p.program_name, p.provider_key, o.offer_status, o.created_at, o.updated_at,
                o.published_at, o.closed_at
         FROM referral_offers o
         JOIN referral_programs p ON p.program_id = o.program_id
         WHERE o.owner_account_id = $1::uuid
         ORDER BY o.updated_at DESC, o.offer_id
         LIMIT $2 OFFSET $3`,
        [input.accountId, limit, offset],
      );
      const iso = (value: Date | string | null): string | null =>
        value === null ? null : new Date(value).toISOString();
      return result.rows.map(row => ({
        offerId: row.offer_id, title: row.title, description: row.description,
        rewardSummary: row.reward_summary, programId: row.program_id,
        programName: row.program_name, providerKey: row.provider_key,
        offerStatus: row.offer_status, createdAt: iso(row.created_at)!,
        updatedAt: iso(row.updated_at)!, publishedAt: iso(row.published_at),
        closedAt: iso(row.closed_at),
      }));
    } finally { client.release(); }
  }

  async listMyExchanges(input: { accountId: string; limit?: number; offset?: number }): Promise<Array<{
    exchangeId: string; offerId: string; offerTitle: string; exchangeStatus: string;
    role: "owner" | "requester"; counterpartyHandle: string; createdAt: string; updatedAt: string;
  }>> {
    uuid(input.accountId, "accountId");
    const limit = Math.max(1, Math.min(50, Math.trunc(input.limit ?? 20)));
    const offset = Math.max(0, Math.min(10_000, Math.trunc(input.offset ?? 0)));
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        exchange_id: string; offer_id: string; offer_title: string; exchange_status: string;
        role: "owner" | "requester"; counterparty_handle: string;
        owner_completion_confirmed_at: Date | string | null;
        requester_completion_confirmed_at: Date | string | null;
        created_at: Date | string; updated_at: Date | string;
      }>(
        `SELECT e.exchange_id, e.offer_id, o.title AS offer_title, e.exchange_status,
                CASE WHEN e.owner_account_id = $1::uuid THEN 'owner' ELSE 'requester' END AS role,
                counterparty.handle_normalized AS counterparty_handle,
                e.owner_completion_confirmed_at, e.requester_completion_confirmed_at,
                e.created_at, e.updated_at
         FROM exchanges e
         JOIN referral_offers o ON o.offer_id = e.offer_id
         JOIN accounts counterparty ON counterparty.account_id =
           CASE WHEN e.owner_account_id = $1::uuid THEN e.requester_account_id ELSE e.owner_account_id END
         WHERE e.owner_account_id = $1::uuid OR e.requester_account_id = $1::uuid
         ORDER BY e.created_at DESC, e.exchange_id
         LIMIT $2 OFFSET $3`,
        [input.accountId, limit, offset],
      );
      return result.rows.map(row => ({
        exchangeId: row.exchange_id, offerId: row.offer_id, offerTitle: row.offer_title,
        exchangeStatus: row.exchange_status, role: row.role,
        counterpartyHandle: row.counterparty_handle,
        ownerCompletionConfirmed: row.owner_completion_confirmed_at !== null,
        requesterCompletionConfirmed: row.requester_completion_confirmed_at !== null,
        createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
      }));
    } finally { client.release(); }
  }

  /**
   * Returns encrypted referral material only to the exchange requester after the owner
   * accepted the request. Cancelled, disputed, requested and unauthorized exchanges
   * intentionally share the same null result.
   */
  async getReferralForExchange(input: { accountId: string; exchangeId: string }): Promise<{
    referralUrlCiphertext?: Buffer;
    referralCodeCiphertext?: Buffer;
    encryptionKeyRef: string;
  } | null> {
    uuid(input.accountId, "accountId");
    uuid(input.exchangeId, "exchangeId");
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        referral_url_ciphertext: Buffer | null;
        referral_code_ciphertext: Buffer | null;
        encryption_key_ref: string | null;
      }>(
        `SELECT o.referral_url_ciphertext, o.referral_code_ciphertext, o.encryption_key_ref
         FROM exchanges e
          JOIN referral_offers o ON o.offer_id = e.offer_id
          JOIN accounts participant ON participant.account_id = $2::uuid
            AND participant.account_status = 'active'
          WHERE e.exchange_id = $1::uuid
            AND (e.requester_account_id = $2::uuid OR e.owner_account_id = $2::uuid)
            AND e.exchange_status IN ('accepted', 'in_progress', 'completed')
            AND (o.referral_url_ciphertext IS NOT NULL OR o.referral_code_ciphertext IS NOT NULL)
         LIMIT 1`,
        [input.exchangeId, input.accountId],
      );
      const row = result.rows[0];
      if (!row || !row.encryption_key_ref) return null;
      return {
        ...(row.referral_url_ciphertext ? { referralUrlCiphertext: Buffer.from(row.referral_url_ciphertext) } : {}),
        ...(row.referral_code_ciphertext ? { referralCodeCiphertext: Buffer.from(row.referral_code_ciphertext) } : {}),
        encryptionKeyRef: row.encryption_key_ref,
      };
    } finally { client.release(); }
  }

  async verifyProviderAttribution(input: VerifyProviderAttributionInput): Promise<string> {
    uuid(input.entityId, "exchangeId");
    uuid(input.evidenceEventId, "evidenceEventId");
    nonblank(input.providerSourceId, "providerSourceId");
    nonblank(input.providerKey, "providerKey");
    nonblank(input.providerReference, "providerReference");
    return this.command(input.actorAccountId, input.idempotencyKey, "verify_provider_attribution", "exchange", {
      exchangeId: input.entityId, providerSourceId: input.providerSourceId,
      providerKey: input.providerKey, providerReference: input.providerReference,
      evidenceEventId: input.evidenceEventId,
    }, async client => {
      const exchange = await client.query<{ requester_account_id: string; program_id: string; exchange_status: string }>(
        `SELECT e.requester_account_id, o.program_id, e.exchange_status
         FROM exchanges e JOIN referral_offers o ON o.offer_id = e.offer_id
         WHERE e.exchange_id = $1::uuid
           AND e.requester_account_id = $2::uuid
           AND e.exchange_status IN ('in_progress', 'disputed')
         FOR UPDATE OF e`,
        [input.entityId, input.actorAccountId],
      );
      const row = exchange.rows[0];
      if (!row || row.requester_account_id !== input.actorAccountId ||
          !["in_progress", "disputed"].includes(row.exchange_status)) {
        throw new Error("Only the exchange requester can finalize an in-progress or disputed exchange");
      }
      const evidence = await client.query(
        `SELECT 1 FROM event_ledger e
         JOIN evidence_source_registry s ON s.source_id = e.source_id AND s.active = true
         WHERE e.event_id = $1::uuid AND e.subject_id = $2::text
           AND e.event_type = 'referral.attribution_verified'
           AND e.evidence_domain = 'referral_integrity'
           AND e.source = 'provider' AND e.source_id = $3 AND s.source_type = 'provider'`,
        [input.evidenceEventId, input.actorAccountId, input.providerSourceId],
      );
      if (evidence.rows.length !== 1) throw new Error("A matching authenticated provider verification event is required");
      await client.query(
        `INSERT INTO referral_attributions
          (exchange_id, beneficiary_account_id, program_id, provider_key, provider_reference,
           provider_source_id, evidence_event_id, attribution_status, verified_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::uuid, 'verified', clock_timestamp())`,
        [input.entityId, input.actorAccountId, row.program_id, input.providerKey,
          input.providerReference, input.providerSourceId, input.evidenceEventId],
      );
      await client.query(
        `UPDATE exchanges SET exchange_status = 'completed'
         WHERE exchange_id = $1::uuid AND requester_account_id = $2::uuid
           AND exchange_status IN ('in_progress', 'disputed')`,
        [input.entityId, input.actorAccountId],
      );
      return { id: input.entityId, event: {
        subjectId: input.actorAccountId, actorId: input.actorAccountId,
        eventType: "exchange.completed",
        details: { exchangeId: input.entityId, attributionEvidenceEventId: input.evidenceEventId },
      } };
    });
  }

  /** Store only keyed IP fingerprints and refresh a non-blocking risk assessment. */
  async recordAccountIpObservation(input: { accountId: string; ipFingerprint: Buffer }): Promise<void> {
    uuid(input.accountId, "accountId");
    if (!Buffer.isBuffer(input.ipFingerprint) || input.ipFingerprint.length !== 32) {
      throw new Error("ipFingerprint must be a 32-byte HMAC-SHA-256 digest");
    }
    const client = await this.options.pool.connect();
    let inTransaction = false;
    try {
      await client.query("BEGIN");
      inTransaction = true;
      await client.query(
        `INSERT INTO account_ip_observations (account_id, ip_fingerprint)
         VALUES ($1::uuid, $2)
         ON CONFLICT (account_id, ip_fingerprint) DO UPDATE
           SET last_seen_at = clock_timestamp(),
               request_count = account_ip_observations.request_count + 1`,
        [input.accountId, input.ipFingerprint],
      );
      await client.query(
        "DELETE FROM account_ip_observations WHERE last_seen_at < clock_timestamp() - interval '30 days'",
      );
      const configResult = await client.query<IpRiskThresholds>(
        `SELECT review_accounts_1h, step_up_accounts_1h,
                review_accounts_24h, step_up_accounts_24h,
                review_accounts_7d, step_up_accounts_7d
         FROM abuse_detection_config WHERE config_key = 'default'`,
      );
      const thresholds = configResult.rows[0] ?? DEFAULT_IP_RISK_THRESHOLDS;
      const countResult = await client.query<{
        accounts_1h: number; accounts_24h: number; accounts_7d: number;
      }>(
        `SELECT
           count(DISTINCT a.account_id) FILTER (WHERE a.created_at >= clock_timestamp() - interval '1 hour')::int AS accounts_1h,
           count(DISTINCT a.account_id) FILTER (WHERE a.created_at >= clock_timestamp() - interval '24 hours')::int AS accounts_24h,
           count(DISTINCT a.account_id)::int AS accounts_7d
         FROM account_ip_observations o
         JOIN accounts a ON a.account_id = o.account_id
         WHERE o.ip_fingerprint = $1
           AND o.last_seen_at >= clock_timestamp() - interval '7 days'`,
        [input.ipFingerprint],
      );
      const counts = countResult.rows[0] ?? { accounts_1h: 1, accounts_24h: 1, accounts_7d: 1 };
      const assessment = calculateIpCoAccessRisk({
        accounts1h: Number(counts.accounts_1h ?? 1),
        accounts24h: Number(counts.accounts_24h ?? 1),
        accounts7d: Number(counts.accounts_7d ?? 1),
      }, thresholds);
      await client.query(
        `INSERT INTO account_risk_assessment_history (account_id, risk_score, risk_level, signals, evaluated_at)
         VALUES ($1::uuid, $2, $3, $4::jsonb, clock_timestamp())`,
        [input.accountId, assessment.score, assessment.level, JSON.stringify(assessment.signals)],
      );
      await client.query(
        `INSERT INTO account_risk_assessments (account_id, risk_score, risk_level, signals, evaluated_at)
         VALUES ($1::uuid, $2, $3, $4::jsonb, clock_timestamp())
         ON CONFLICT (account_id) DO UPDATE
           SET risk_score = EXCLUDED.risk_score,
               risk_level = EXCLUDED.risk_level,
               signals = EXCLUDED.signals,
               evaluated_at = EXCLUDED.evaluated_at`,
        [input.accountId, assessment.score, assessment.level, JSON.stringify(assessment.signals)],
      );
      await client.query("COMMIT");
      inTransaction = false;
    } catch (error) {
      if (inTransaction) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
      }
      throw error;
    } finally {
      client.release();
    }
  }


  async isMarketplaceAdmin(accountId: string): Promise<boolean> {
    uuid(accountId, "accountId");
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{ allowed: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM marketplace_admin_accounts WHERE account_id = $1::uuid) AS allowed",
        [accountId],
      );
      return result.rows[0]?.allowed === true;
    } finally { client.release(); }
  }

  async getAbuseAdminOverview(): Promise<{
    totalAccounts: number; activeAccounts: number; assessedAccounts: number;
    riskCounts: { low: number; review: number; step_up: number };
    reviewCounts: { unreviewed: number; reviewed: number; false_positive: number; escalated: number };
    config: IpRiskThresholds;
    configUpdatedAt: string | null;
  }> {
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        total_accounts: number; active_accounts: number; assessed_accounts: number;
        low_count: number; review_count: number; step_up_count: number;
        unreviewed_count: number; reviewed_count: number; false_positive_count: number; escalated_count: number;
        review_accounts_1h: number; step_up_accounts_1h: number;
        review_accounts_24h: number; step_up_accounts_24h: number;
        review_accounts_7d: number; step_up_accounts_7d: number;
        config_updated_at: Date | string | null;
      }>(
        `SELECT
          (SELECT count(*)::int FROM accounts) AS total_accounts,
          (SELECT count(*)::int FROM accounts WHERE account_status = 'active') AS active_accounts,
          count(r.account_id)::int AS assessed_accounts,
          count(*) FILTER (WHERE r.risk_level = 'low')::int AS low_count,
          count(*) FILTER (WHERE r.risk_level = 'review')::int AS review_count,
          count(*) FILTER (WHERE r.risk_level = 'step_up')::int AS step_up_count,
          count(*) FILTER (WHERE r.review_status = 'unreviewed')::int AS unreviewed_count,
          count(*) FILTER (WHERE r.review_status = 'reviewed')::int AS reviewed_count,
          count(*) FILTER (WHERE r.review_status = 'false_positive')::int AS false_positive_count,
          count(*) FILTER (WHERE r.review_status = 'escalated')::int AS escalated_count,
          c.review_accounts_1h, c.step_up_accounts_1h,
          c.review_accounts_24h, c.step_up_accounts_24h,
          c.review_accounts_7d, c.step_up_accounts_7d, c.updated_at AS config_updated_at
         FROM abuse_detection_config c
         LEFT JOIN account_risk_assessments r ON true
         WHERE c.config_key = 'default'
         GROUP BY c.review_accounts_1h, c.step_up_accounts_1h,
                  c.review_accounts_24h, c.step_up_accounts_24h,
                  c.review_accounts_7d, c.step_up_accounts_7d, c.updated_at`,
      );
      const row = result.rows[0];
      if (!row) throw new Error("Abuse detection configuration is missing");
      return {
        totalAccounts: Number(row.total_accounts), activeAccounts: Number(row.active_accounts),
        assessedAccounts: Number(row.assessed_accounts),
        riskCounts: { low: Number(row.low_count), review: Number(row.review_count), step_up: Number(row.step_up_count) },
        reviewCounts: {
          unreviewed: Number(row.unreviewed_count), reviewed: Number(row.reviewed_count),
          false_positive: Number(row.false_positive_count), escalated: Number(row.escalated_count),
        },
        config: {
          review_accounts_1h: Number(row.review_accounts_1h), step_up_accounts_1h: Number(row.step_up_accounts_1h),
          review_accounts_24h: Number(row.review_accounts_24h), step_up_accounts_24h: Number(row.step_up_accounts_24h),
          review_accounts_7d: Number(row.review_accounts_7d), step_up_accounts_7d: Number(row.step_up_accounts_7d),
        },
        configUpdatedAt: row.config_updated_at ? new Date(row.config_updated_at).toISOString() : null,
      };
    } finally { client.release(); }
  }

  async listAbuseRiskAccounts(input: {
    riskLevel?: "low" | "review" | "step_up" | "elevated";
    reviewStatus?: "unreviewed" | "reviewed" | "false_positive" | "escalated";
    limit?: number;
  } = {}): Promise<Array<{
    accountId: string; handle: string; displayName: string; accountStatus: string;
    riskScore: number; riskLevel: string; signals: Record<string, unknown>;
    reviewStatus: string; reviewNote: string | null; evaluatedAt: string;
    relatedAccounts: Array<{ accountId: string; handle: string; exchangeCount: number; reciprocal: boolean }>;
  }>> {
    const limit = Math.max(1, Math.min(100, Math.trunc(input.limit ?? 50)));
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        account_id: string; handle_normalized: string; display_name: string; account_status: string;
        risk_score: number; risk_level: string; signals: Record<string, unknown>;
        review_status: string; admin_review_note: string | null; evaluated_at: Date | string;
        related_accounts: Array<{ accountId: string; handle: string; exchangeCount: number; reciprocal: boolean }> | string;
      }>(
        `SELECT a.account_id, a.handle_normalized, a.display_name, a.account_status,
                r.risk_score, r.risk_level, r.signals, r.review_status,
                r.admin_review_note, r.evaluated_at,
                COALESCE(rel.related_accounts, '[]'::json) AS related_accounts
         FROM account_risk_assessments r
         JOIN accounts a ON a.account_id = r.account_id
         LEFT JOIN LATERAL (
           SELECT json_agg(json_build_object(
             'accountId', grouped.account_id,
             'handle', grouped.handle_normalized,
             'exchangeCount', grouped.exchange_count,
             'reciprocal', grouped.owner_to_other > 0 AND grouped.requester_to_other > 0
           ) ORDER BY grouped.exchange_count DESC, grouped.handle_normalized) AS related_accounts
           FROM (
             SELECT a2.account_id, a2.handle_normalized,
                    count(DISTINCT e.exchange_id)::int AS exchange_count,
                    count(DISTINCT e.exchange_id) FILTER (WHERE e.owner_account_id = a.account_id)::int AS owner_to_other,
                    count(DISTINCT e.exchange_id) FILTER (WHERE e.requester_account_id = a.account_id)::int AS requester_to_other
             FROM account_ip_observations o1
             JOIN account_ip_observations o2
               ON o2.ip_fingerprint = o1.ip_fingerprint
              AND o2.account_id <> o1.account_id
              AND o2.last_seen_at >= clock_timestamp() - interval '7 days'
             JOIN accounts a2 ON a2.account_id = o2.account_id
             LEFT JOIN exchanges e
               ON ((e.owner_account_id = a.account_id AND e.requester_account_id = a2.account_id)
                OR (e.requester_account_id = a.account_id AND e.owner_account_id = a2.account_id))
              AND e.created_at >= clock_timestamp() - interval '30 days'
             WHERE o1.account_id = a.account_id
               AND o1.last_seen_at >= clock_timestamp() - interval '7 days'
             GROUP BY a2.account_id, a2.handle_normalized
             ORDER BY count(DISTINCT e.exchange_id) DESC, a2.handle_normalized
             LIMIT 10
           ) grouped
         ) rel ON true
         WHERE ($1::text IS NULL OR ($1 = 'elevated' AND r.risk_score >= 20) OR ($1 <> 'elevated' AND r.risk_level = $1))
           AND ($2::text IS NULL OR r.review_status = $2)
         ORDER BY r.risk_score DESC, r.evaluated_at DESC
         LIMIT $3`,
        [input.riskLevel ?? null, input.reviewStatus ?? null, limit],
      );
      return result.rows.map(row => ({
        accountId: row.account_id, handle: row.handle_normalized, displayName: row.display_name,
        accountStatus: row.account_status, riskScore: Number(row.risk_score), riskLevel: row.risk_level,
        signals: row.signals ?? {}, reviewStatus: row.review_status, reviewNote: row.admin_review_note,
        evaluatedAt: new Date(row.evaluated_at).toISOString(),
        relatedAccounts: typeof row.related_accounts === "string" ? JSON.parse(row.related_accounts) : (row.related_accounts ?? []),
      }));
    } finally { client.release(); }
  }

  async updateAbuseRiskConfig(input: {
    actorAccountId: string; config: IpRiskThresholds;
  }): Promise<IpRiskThresholds> {
    uuid(input.actorAccountId, "actorAccountId");
    const values = Object.values(input.config);
    if (values.some(value => !Number.isInteger(value) || value < 2 || value > 1000) ||
        input.config.step_up_accounts_1h <= input.config.review_accounts_1h ||
        input.config.step_up_accounts_24h <= input.config.review_accounts_24h ||
        input.config.step_up_accounts_7d <= input.config.review_accounts_7d) {
      throw new Error("Abuse risk thresholds must be integers between 2 and 1000 with step-up above review");
    }
    const client = await this.options.pool.connect();
    let inTransaction = false;
    try {
      await client.query("BEGIN"); inTransaction = true;
      const before = await client.query<IpRiskThresholds>(
        "SELECT review_accounts_1h, step_up_accounts_1h, review_accounts_24h, step_up_accounts_24h, review_accounts_7d, step_up_accounts_7d FROM abuse_detection_config WHERE config_key = 'default' FOR UPDATE",
      );
      const updated = await client.query<IpRiskThresholds>(
        `UPDATE abuse_detection_config SET
          review_accounts_1h = $1, step_up_accounts_1h = $2,
          review_accounts_24h = $3, step_up_accounts_24h = $4,
          review_accounts_7d = $5, step_up_accounts_7d = $6,
          updated_at = clock_timestamp()
         WHERE config_key = 'default'
         RETURNING review_accounts_1h, step_up_accounts_1h,
                   review_accounts_24h, step_up_accounts_24h,
                   review_accounts_7d, step_up_accounts_7d`,
        [input.config.review_accounts_1h, input.config.step_up_accounts_1h,
         input.config.review_accounts_24h, input.config.step_up_accounts_24h,
         input.config.review_accounts_7d, input.config.step_up_accounts_7d],
      );
      const after = updated.rows[0];
      if (!after) throw new Error("Abuse detection configuration is missing");
      await client.query(
        `INSERT INTO abuse_admin_audit_log (admin_account_id, action, before_state, after_state)
         VALUES ($1::uuid, 'config.updated', $2::jsonb, $3::jsonb)`,
        [input.actorAccountId, JSON.stringify(before.rows[0] ?? {}), JSON.stringify(after)],
      );
      await client.query("COMMIT"); inTransaction = false;
      return after;
    } catch (error) {
      if (inTransaction) { try { await client.query("ROLLBACK"); } catch { /* preserve original */ } }
      throw error;
    } finally { client.release(); }
  }

  async reviewAbuseAccount(input: {
    actorAccountId: string; targetAccountId: string;
    reviewStatus: "reviewed" | "false_positive" | "escalated" | "unreviewed";
    note: string | null;
  }): Promise<void> {
    uuid(input.actorAccountId, "actorAccountId"); uuid(input.targetAccountId, "targetAccountId");
    if (input.note !== null && input.note.length > 1000) throw new Error("Review note is too long");
    const client = await this.options.pool.connect();
    let inTransaction = false;
    try {
      await client.query("BEGIN"); inTransaction = true;
      const before = await client.query(
        "SELECT review_status, admin_review_note FROM account_risk_assessments WHERE account_id = $1::uuid FOR UPDATE",
        [input.targetAccountId],
      );
      if (!before.rows[0]) throw new Error("Risk assessment not found");
      await client.query(
        `UPDATE account_risk_assessments SET review_status = $2,
          admin_review_note = $3, admin_reviewed_by = $4::uuid,
          admin_reviewed_at = clock_timestamp()
         WHERE account_id = $1::uuid`,
        [input.targetAccountId, input.reviewStatus, input.note, input.actorAccountId],
      );
      const after = { reviewStatus: input.reviewStatus, note: input.note };
      await client.query(
        `INSERT INTO abuse_admin_audit_log (admin_account_id, action, target_account_id, before_state, after_state)
         VALUES ($1::uuid, 'account.reviewed', $2::uuid, $3::jsonb, $4::jsonb)`,
        [input.actorAccountId, input.targetAccountId, JSON.stringify(before.rows[0]), JSON.stringify(after)],
      );
      await client.query("COMMIT"); inTransaction = false;
    } catch (error) {
      if (inTransaction) { try { await client.query("ROLLBACK"); } catch { /* preserve original */ } }
      throw error;
    } finally { client.release(); }
  }


  async listAbuseRiskHistory(targetAccountId: string): Promise<Array<{
    riskScore: number; riskLevel: string; signals: Record<string, unknown>; evaluatedAt: string;
  }>> {
    uuid(targetAccountId, "targetAccountId");
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        risk_score: number; risk_level: string; signals: Record<string, unknown>; evaluated_at: Date | string;
      }>(
        `SELECT risk_score, risk_level, signals, evaluated_at
         FROM account_risk_assessment_history
         WHERE account_id = $1::uuid
         ORDER BY evaluated_at DESC
         LIMIT 50`,
        [targetAccountId],
      );
      return result.rows.map(row => ({
        riskScore: Number(row.risk_score), riskLevel: row.risk_level,
        signals: row.signals ?? {}, evaluatedAt: new Date(row.evaluated_at).toISOString(),
      }));
    } finally { client.release(); }
  }

  async listAbuseAdminAuditLog(limit = 50): Promise<Array<{
    auditId: number; action: string; targetAccountId: string | null;
    adminHandle: string; beforeState: Record<string, unknown>;
    afterState: Record<string, unknown>; createdAt: string;
  }>> {
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{
        audit_id: number; action: string; target_account_id: string | null;
        admin_handle: string; before_state: Record<string, unknown>;
        after_state: Record<string, unknown>; created_at: Date | string;
      }>(
        `SELECT l.audit_id, l.action, l.target_account_id, a.handle_normalized AS admin_handle,
                l.before_state, l.after_state, l.created_at
         FROM abuse_admin_audit_log l
         JOIN accounts a ON a.account_id = l.admin_account_id
         ORDER BY l.created_at DESC LIMIT $1`,
        [safeLimit],
      );
      return result.rows.map(row => ({
        auditId: Number(row.audit_id), action: row.action, targetAccountId: row.target_account_id,
        adminHandle: row.admin_handle, beforeState: row.before_state ?? {},
        afterState: row.after_state ?? {}, createdAt: new Date(row.created_at).toISOString(),
      }));
    } finally { client.release(); }
  }

}
