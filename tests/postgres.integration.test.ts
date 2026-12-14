import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresEventStore } from "../packages/simulation-engine/src/postgres-event-store.js";
import { PostgresEvidenceNonceStore } from "../packages/simulation-engine/src/postgres-evidence-nonce-store.js";
import { PostgresOutboxWorker } from "../packages/simulation-engine/src/postgres-outbox-worker.js";
import { PostgresMarketplaceService } from "../packages/simulation-engine/src/postgres-marketplace-service.js";
import { PostgresProviderCatalogService } from "../packages/simulation-engine/src/postgres-provider-catalog-service.js";
import type { EventIngestionInput } from "../packages/simulation-engine/src/event-registry.js";
import type { PgPool } from "../packages/simulation-engine/src/postgres-event-store.js";

const connectionString = process.env.DATABASE_URL;
const runtimeRoleName = `referral_exchange_runtime_test_${randomUUID().replaceAll('-', '')}`;
const marketplaceRoleName = "referral_exchange_marketplace_limited";
const runtimeRolePassword = randomUUID() + randomUUID();
const integration = Boolean(connectionString);
const pool = integration ? new Pool({ connectionString, max: 12 }) : null;
let limitedPool: Pool | null = null;
let limitedPg: PgPool | undefined;
let marketplacePool: Pool | null = null;
let marketplacePg: PgPool | undefined;
const pg = pool as unknown as PgPool;
const describeIfDatabase = integration ? describe.sequential : describe.skip;

async function provisionSource(sourceId: string, eventType = "exchange.completed"): Promise<void> {
  await pool!.query(
    `INSERT INTO evidence_source_registry (source_id, source_type, auth_method, active)
     VALUES ($1, 'provider', 'platform_internal', true)`,
    [sourceId],
  );
  await pool!.query(
    `INSERT INTO evidence_source_event_permissions (source_id, event_type, event_version)
     VALUES ($1, $2, 1)`,
    [sourceId, eventType],
  );
}

async function provisionPlatformSource(sourceId: string, eventTypes: string[]): Promise<void> {
  await pool!.query(
    `INSERT INTO evidence_source_registry (source_id, source_type, auth_method, active)
     VALUES ($1, 'platform', 'platform_internal', true)`,
    [sourceId],
  );
  for (const eventType of eventTypes) {
    await pool!.query(
      `INSERT INTO evidence_source_event_permissions (source_id, event_type, event_version)
       VALUES ($1, $2, 1)`,
      [sourceId, eventType],
    );
  }
}

function eventInput(sourceId: string, subjectId = "account-integration-1", suffix = randomUUID()): EventIngestionInput {
  return {
    subjectId, eventType: "exchange.completed", eventVersion: 1,
    occurredAt: new Date(Date.now() - 1000).toISOString(),
    source: "provider", sourceId, sourceRecordId: "record-" + suffix,
    idempotencyKey: "delivery-" + suffix, payloadDigest: "sha256:" + suffix,
  };
}
async function createTestProgram(providerKey: string, programKey: string, programName: string): Promise<string> {
  const provider = await pool!.query(
    "INSERT INTO referral_providers (provider_key, display_name, status) VALUES ($1, $1, 'active') RETURNING provider_id",
    [providerKey],
  );
  const program = await pool!.query(
    "INSERT INTO referral_programs (provider_id, provider_key, program_key, program_name) VALUES ($1, $2, $3, $4) RETURNING program_id",
    [provider.rows[0].provider_id, providerKey, programKey, programName],
  );
  return program.rows[0].program_id as string;
}

async function createTestMarketVariant(programId: string): Promise<string> {
  const variant = await pool!.query(
    `INSERT INTO program_market_variants (program_id, country_code, locale, currency, status)
     VALUES ($1::uuid, 'PL', 'pl-PL', 'PLN', 'active') RETURNING variant_id`,
    [programId],
  );
  return variant.rows[0].variant_id as string;
}

async function createOutboxEvent(sourceId: string) {
  // Keep each worker test isolated: only its newly-created event may be pending.
  await pool!.query(`UPDATE event_outbox
    SET delivered_at = clock_timestamp(), locked_at = NULL, locked_by = NULL, lease_token = NULL
    WHERE delivered_at IS NULL AND dead_lettered_at IS NULL`);
  const input = eventInput(sourceId);
  const result = await new PostgresEventStore(pg).ingest(input);
  return result.event.eventId;
}

beforeAll(async () => {
  if (!pool) return;
  const migration1 = await readFile(new URL("../migrations/001_event_ledger.sql", import.meta.url), "utf8");
  const migration2 = await readFile(new URL("../migrations/002_hmac_and_outbox_worker.sql", import.meta.url), "utf8");
  const migration3 = await readFile(new URL("../migrations/003_marketplace_domain.sql", import.meta.url), "utf8");
  const migration4 = await readFile(new URL("../migrations/004_marketplace_commands.sql", import.meta.url), "utf8");
  const migration5 = await readFile(new URL("../migrations/005_marketplace_offer_events.sql", import.meta.url), "utf8");
  const migration6 = await readFile(new URL("../migrations/006_marketplace_runtime_support.sql", import.meta.url), "utf8");
  const migration12 = await readFile(new URL("../migrations/012_exchange_two_party_completion.sql", import.meta.url), "utf8");
  const migration13 = await readFile(new URL("../migrations/013_shared_ip_abuse_signals.sql", import.meta.url), "utf8");
  const migration14 = await readFile(new URL("../migrations/014_abuse_admin_console.sql", import.meta.url), "utf8");
  const migration15 = await readFile(new URL("../migrations/015_provider_catalog_and_proposals.sql", import.meta.url), "utf8");
  const migration16 = await readFile(new URL("../migrations/016_provider_proposal_program_name.sql", import.meta.url), "utf8");
  const migration16Directory = await readFile(new URL("../migrations/016_public_referral_directory.sql", import.meta.url), "utf8");
  const migration17 = await readFile(new URL("../migrations/017_grant_runtime_program_insert.sql", import.meta.url), "utf8");
  const migration18 = await readFile(new URL("../migrations/018_fix_runtime_catalog_and_offer_read_grants.sql", import.meta.url), "utf8");
  const migration19 = await readFile(new URL("../migrations/019_my_referrals_provider_memberships.sql", import.meta.url), "utf8");
  const migration20 = await readFile(new URL("../migrations/020_canonical_my_referrals.sql", import.meta.url), "utf8");
  const migration21 = await readFile(new URL("../migrations/021_canonical_referral_lifecycle.sql", import.meta.url), "utf8");
  const migration22 = await readFile(new URL("../migrations/022_canonical_membership_archive_semantics.sql", import.meta.url), "utf8");
  const migration23 = await readFile(new URL("../migrations/023_provider_proposal_idempotency.sql", import.meta.url), "utf8");
  const migration24 = await readFile(new URL("../migrations/024_marketplace_offer_terminal_events.sql", import.meta.url), "utf8");
  await pool.query(migration1);
  await pool.query(migration2);
  await pool.query(migration3);
  await pool.query(migration4);
  await pool.query(migration5);
  await pool.query(migration6);
  // Production migrations grant permissions to this shared runtime role.
  // Create it once in the dedicated integration database; preserve it across CI reruns.
  const sharedRuntimeRole = await pool.query(
    "SELECT 1 FROM pg_roles WHERE rolname=$1",
    ["referral_exchange_marketplace_runtime"],
  );
  if (sharedRuntimeRole.rowCount === 0) {
    await pool.query("CREATE ROLE referral_exchange_marketplace_runtime NOLOGIN");
  }
  await pool.query(migration12);
  await pool.query(migration13);
  await pool.query(migration14);
  await pool.query(migration15);
  await pool.query(migration16);
  await pool.query(migration16Directory);
  await pool.query(migration17);
  await pool.query(migration18);
  await pool.query(migration19);
  // Apply once to ensure the additive canonical tables exist, then clear the dedicated
  // integration database before seeding legacy rows for a real backfill/idempotency test.
  await pool.query(migration20);
  await pool.query(migration21);
  await pool.query(migration22);
  await pool.query(migration23);
  await pool.query(migration24);
  const resetMarketplaceTestData = `TRUNCATE
    referral_entry_activity, referral_entry_reports,
    referral_link_validation_events, marketplace_listing_wanted_providers, marketplace_listings,
    referral_entry_sources, referral_entry_backfill_issues, referral_entries, provider_referral_link_rules,
    marketplace_command_idempotency, referral_attributions, exchange_event_links, exchanges,
    referral_offers, public_referral_reports, public_referrals, referral_programs, accounts,
    event_outbox, event_lineage, event_ledger, evidence_delivery_nonces,
    evidence_source_event_permissions, evidence_source_registry RESTART IDENTITY CASCADE`;
  await pool.query(resetMarketplaceTestData);

  const migration20Suffix = randomUUID().replaceAll("-", "").slice(0, 8);
  const migration20Source = "canonical-backfill-" + migration20Suffix;
  await provisionPlatformSource(migration20Source, [
    "account.created", "referral_offer.created", "referral_offer.published", "exchange.requested",
  ]);
  const migration20Service = new PostgresMarketplaceService({ pool: pg, platformSourceId: migration20Source });
  const migration20Owner = await migration20Service.provisionAccount({
    authProvider: "canonical-backfill-test", verifiedSubjectId: "owner-" + migration20Source,
    handle: "canon_owner_" + migration20Suffix, displayName: "Canonical migration owner",
  });
  const migration20Requester = await migration20Service.provisionAccount({
    authProvider: "canonical-backfill-test", verifiedSubjectId: "requester-" + migration20Source,
    handle: "canon_req_" + migration20Suffix, displayName: "Canonical migration requester",
  });
  const migration20Program = await createTestProgram(
    "canonical-provider-" + migration20Source,
    "canonical-program-" + migration20Source,
    "Canonical migration program",
  );
  const migration20Variant = await createTestMarketVariant(migration20Program);
  const migration20Offer = await migration20Service.createOffer({
    actorAccountId: migration20Owner,
    idempotencyKey: "canonical-offer-" + migration20Source,
    programId: migration20Program,
    marketVariantId: migration20Variant,
    title: "Legacy exchange referral",
    referralUrlCiphertext: Buffer.from("encrypted-legacy-offer"),
    encryptionKeyRef: "kms://integration/canonical-backfill",
  });
  await migration20Service.publishOffer({
    actorAccountId: migration20Owner,
    idempotencyKey: "canonical-publish-" + migration20Source,
    entityId: migration20Offer,
  });
  const migration20Exchange = await migration20Service.requestExchange({
    actorAccountId: migration20Requester,
    idempotencyKey: "canonical-exchange-" + migration20Source,
    entityId: migration20Offer,
  });
  const migration20Provider = await pool.query(
    "SELECT provider_id FROM referral_programs WHERE program_id=$1::uuid",
    [migration20Program],
  );
  await pool.query(
    "INSERT INTO public_referrals (owner_account_id, provider_id, market_variant_id, title, category, description, referral_url_ciphertext, encryption_key_ref, status) " +
    "VALUES ($1::uuid, $2::uuid, $3::uuid, 'Legacy catalog referral', 'Finanse', 'Imported directory entry', $4::bytea, 'kms://integration/canonical-backfill', 'published')",
    [migration20Owner, migration20Provider.rows[0].provider_id, migration20Variant, Buffer.from("encrypted-legacy-directory")],
  );

  // The migration is safe to re-run and imports both old sources without changing offer IDs.
  await pool.query(migration20);
  await pool.query(migration21);
  await pool.query(migration22);
  const migration20Audit = await pool.query(
    `SELECT e.referral_entry_id, e.legacy_source_type, e.validation_status, e.catalog_status,
            l.listing_status, l.legacy_offer_id,
            e.referral_url_ciphertext IS NOT NULL AS has_ciphertext
     FROM referral_entries e
     LEFT JOIN marketplace_listings l ON l.referral_entry_id=e.referral_entry_id
     WHERE e.owner_account_id=$1::uuid
     ORDER BY e.legacy_source_type`,
    [migration20Owner],
  );
  expect(migration20Audit.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({
      legacy_source_type: "referral_offers", validation_status: "legacy_unverified",
      catalog_status: "not_published", listing_status: "active",
      legacy_offer_id: migration20Offer, has_ciphertext: true,
    }),
    expect.objectContaining({
      legacy_source_type: "public_referrals", validation_status: "legacy_moderated",
      catalog_status: "published", listing_status: null, legacy_offer_id: null,
      has_ciphertext: true,
    }),
  ]));
  const migration21OfferLink = await pool.query(
    "SELECT referral_entry_id FROM referral_offers WHERE offer_id=$1::uuid",
    [migration20Offer],
  );
  const myCanonicalOffers = await migration20Service.listMyOffers({ accountId: migration20Owner, limit: 50 });
  expect(myCanonicalOffers.find(offer => offer.offerId === migration20Offer)?.referralEntryId)
    .toBe(migration21OfferLink.rows[0].referral_entry_id);
  expect(migration21OfferLink.rows[0].referral_entry_id).toBe(
    migration20Audit.rows.find(row => row.legacy_source_type === "referral_offers").referral_entry_id,
  );
  const migration20ExchangeLink = await pool.query(
    `SELECT e.offer_id, l.legacy_offer_id
     FROM exchanges e
     JOIN marketplace_listings l ON l.legacy_offer_id=e.offer_id
     WHERE e.exchange_id=$1::uuid`,
    [migration20Exchange],
  );
  expect(migration20ExchangeLink.rows).toEqual([{ offer_id: migration20Offer, legacy_offer_id: migration20Offer }]);
  const migration20Membership = await pool.query(
    "SELECT count(*)::int AS count FROM account_referral_provider_memberships WHERE account_id=$1::uuid AND provider_id=$2::uuid",
    [migration20Owner, migration20Provider.rows[0].provider_id],
  );
  expect(migration20Membership.rows[0].count).toBe(1);

  // The canonical record is authoritative after linking: archiving it removes the
  // provider membership even while compatibility rows and historical exchange IDs remain.
  await pool.query(
    "UPDATE referral_entries SET archived_at=clock_timestamp() WHERE owner_account_id=$1::uuid",
    [migration20Owner],
  );
  const archivedMembership = await pool.query(
    "SELECT count(*)::int AS count FROM account_referral_provider_memberships WHERE account_id=$1::uuid",
    [migration20Owner],
  );
  expect(archivedMembership.rows[0].count).toBe(0);
  const archivedOfferDiscovery = await migration20Service.listActiveOffers({ limit: 50, offset: 0 });
  expect(archivedOfferDiscovery.some(offer => offer.offerId === migration20Offer)).toBe(false);
  const preservedExchange = await pool.query(
    "SELECT count(*)::int AS count FROM exchanges WHERE exchange_id=$1::uuid AND offer_id=$2::uuid",
    [migration20Exchange, migration20Offer],
  );
  expect(preservedExchange.rows[0].count).toBe(1);

  const migration20Issues = await pool.query(
    "SELECT count(*)::int AS count FROM referral_entry_backfill_issues",
  );
  expect(migration20Issues.rows[0].count).toBe(0);
  await pool.query(resetMarketplaceTestData);

  // Per-run random passwords avoid leaving reusable credentials in the Neon test project.
  // Exercise application paths with a non-owner role. Administrative registries and
  // immutable ledger rows are read-only; only outbox/nonce operational columns are mutable.
  await pool.query(`CREATE ROLE ${runtimeRoleName} LOGIN PASSWORD '${runtimeRolePassword}'`);
  await pool.query(`GRANT USAGE ON SCHEMA public TO ${runtimeRoleName}`);
  await pool.query(`GRANT SELECT ON event_type_registry, evidence_source_registry, evidence_source_event_permissions TO ${runtimeRoleName}`);
  await pool.query(`GRANT SELECT, INSERT ON event_ledger, event_lineage TO ${runtimeRoleName}`);
  await pool.query(`GRANT SELECT, INSERT ON event_outbox TO ${runtimeRoleName}`);
  await pool.query(`GRANT UPDATE (available_at, attempts, locked_at, locked_by, lease_token, delivered_at, last_error, dead_lettered_at) ON event_outbox TO ${runtimeRoleName}`);
  await pool.query(`GRANT USAGE, SELECT ON SEQUENCE event_outbox_outbox_id_seq TO ${runtimeRoleName}`);
  await pool.query(`GRANT SELECT, INSERT, UPDATE (delivery_id, request_fingerprint, first_seen_at, expires_at) ON evidence_delivery_nonces TO ${runtimeRoleName}`);

  // A persistent NOLOGIN role exercises effective column-scoped permissions via SET ROLE.
  // Neon branch proxies do not reliably authenticate ad-hoc PostgreSQL LOGIN roles.
  const limitedRoleExists = await pool.query(
    "SELECT 1 FROM pg_roles WHERE rolname=$1",
    [marketplaceRoleName],
  );
  if (limitedRoleExists.rowCount === 0) {
    await pool.query(`CREATE ROLE ${marketplaceRoleName} NOLOGIN`);
  } else {
    await pool.query(`ALTER ROLE ${marketplaceRoleName} NOLOGIN PASSWORD NULL`);
  }
  await pool.query(`GRANT ${marketplaceRoleName} TO CURRENT_USER`);
  await pool.query(`GRANT USAGE ON SCHEMA public TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (account_id, account_status, auth_provider, auth_subject_id, handle_normalized),
    INSERT (auth_provider, auth_subject_id, handle_normalized, display_name) ON accounts TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (program_id, program_status, program_name, provider_key, provider_id) ON referral_programs TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT ON referral_providers, program_market_variants TO ${marketplaceRoleName}`);
  // security_invoker provider membership view: grant only its base columns.
  await pool.query(`GRANT SELECT ON account_referral_provider_memberships TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (referral_entry_id, owner_account_id, provider_id, archived_at) ON referral_entries TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (source_type, source_record_id, referral_entry_id) ON referral_entry_sources TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (referral_id, owner_account_id, provider_id) ON public_referrals TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (offer_id, owner_account_id, referral_entry_id) ON referral_offers TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (program_id, provider_id) ON referral_programs TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (listing_id, legacy_offer_id, listing_status, matching_mode) ON marketplace_listings TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (listing_id, provider_id) ON marketplace_listing_wanted_providers TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (offer_id, owner_account_id, program_id, offer_status, title, description, reward_summary,
    created_at, updated_at, published_at, closed_at, has_referral_secret, referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref, market_variant_id, referral_entry_id),
    INSERT (owner_account_id, program_id, market_variant_id, title, description, reward_summary, referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref),
    UPDATE (title, description, reward_summary, offer_status, published_at, closed_at, updated_at)
    ON referral_offers TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (exchange_id, offer_id, owner_account_id, requester_account_id, exchange_status, created_at, updated_at,
    owner_completion_confirmed_at, requester_completion_confirmed_at),
    INSERT (offer_id, owner_account_id, requester_account_id),
    UPDATE (exchange_status, owner_completion_confirmed_at, requester_completion_confirmed_at)
    ON exchanges TO ${marketplaceRoleName}`);
  await pool.query(`GRANT INSERT (exchange_id, beneficiary_account_id, program_id, provider_key, provider_reference,
    provider_source_id, evidence_event_id, attribution_status, verified_at) ON referral_attributions TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (actor_account_id, idempotency_key, request_fingerprint, command_type, result_entity_type, result_entity_id),
    INSERT (actor_account_id, idempotency_key, command_type, request_fingerprint, result_entity_type),
    UPDATE (result_entity_id) ON marketplace_command_idempotency TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (event_type, event_version, evidence_domain, active) ON event_type_registry TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (source_id, source_type, active) ON evidence_source_registry TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (source_id, event_type, event_version) ON evidence_source_event_permissions TO ${marketplaceRoleName}`);
  await pool.query(`GRANT SELECT (event_id, source_id, idempotency_key, source_record_id, content_fingerprint, subject_id, evidence_domain, event_type, source),
    INSERT (subject_id, actor_id, event_type, event_version, evidence_domain, source, source_id, source_record_id,
      idempotency_key, content_fingerprint, payload_digest, occurred_at, schema_version)
    ON event_ledger TO ${marketplaceRoleName}`);
  await pool.query(`GRANT INSERT (event_id, topic, payload) ON event_outbox TO ${marketplaceRoleName}`);
  await pool.query(`GRANT USAGE, SELECT ON SEQUENCE event_outbox_outbox_id_seq TO ${marketplaceRoleName}`);

  const runtimeUrl = new URL(connectionString!);
  runtimeUrl.username = runtimeRoleName;
  runtimeUrl.password = runtimeRolePassword;
  limitedPool = new Pool({ connectionString: runtimeUrl.toString(), max: 6 });
  limitedPg = limitedPool as unknown as PgPool;

  marketplacePool = new Pool({
    connectionString: connectionString!,
    options: `-c role=${marketplaceRoleName}`,
    max: 6,
  });
  marketplacePg = marketplacePool as unknown as PgPool;
}, 30_000);

describeIfDatabase("PostgreSQL 17 integration: event ledger, nonce claims and outbox", () => {


  it("runs idempotent marketplace commands and provider-confirmed completion atomically with the event ledger", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const platformSource = "market-platform-" + suffix;
    await provisionPlatformSource(platformSource, [
      "account.created", "referral_offer.created", "referral_offer.published", "exchange.requested",
      "exchange.accepted", "exchange.started", "exchange.cancelled", "exchange.disputed", "exchange.completed",
      "exchange.completion_confirmed", "referral_offer.updated",
    ]);
    const service = new PostgresMarketplaceService({ pool: pg, platformSourceId: platformSource });
    const owner = await service.provisionAccount({
      authProvider: "market-test", verifiedSubjectId: "owner-subject-" + suffix,
      handle: "market_owner_" + suffix, displayName: "Offer owner",
    });
    const requester = await service.provisionAccount({
      authProvider: "market-test", verifiedSubjectId: "requester-subject-" + suffix,
      handle: "market_req_" + suffix, displayName: "Requester",
    });
    expect(await service.provisionAccount({
      authProvider: "market-test", verifiedSubjectId: "owner-subject-" + suffix,
      handle: "ignored_handle_" + suffix, displayName: "Changed name is not applied on replay",
    })).toBe(owner);
    const program = await createTestProgram("market-provider-" + suffix, "market-program-" + suffix, "Service test program");
    const marketVariantId = await createTestMarketVariant(program);
    const createKey = "create-offer-" + suffix;
    const offerId = await service.createOffer({
      actorAccountId: owner, idempotencyKey: createKey, programId: program, marketVariantId,
      title: "Marketplace service test", referralUrlCiphertext: Buffer.from("encrypted-test-payload"),
      encryptionKeyRef: "kms://integration/test-key",
    });
    expect(await service.createOffer({
      actorAccountId: owner, idempotencyKey: createKey, programId: program, marketVariantId,
      title: "Marketplace service test", referralUrlCiphertext: Buffer.from("encrypted-test-payload"),
      encryptionKeyRef: "kms://integration/test-key",
    })).toBe(offerId);
    await expect(service.createOffer({
      actorAccountId: owner, idempotencyKey: createKey, programId: program, marketVariantId,
      title: "Different payload", referralUrlCiphertext: Buffer.from("encrypted-test-payload"),
      encryptionKeyRef: "kms://integration/test-key",
    })).rejects.toThrow(/Idempotency key reused/);

    await expect(service.updateOffer({      actorAccountId: requester, idempotencyKey: "unauthorized-edit-" + suffix,
      entityId: offerId, title: "Unauthorized edit",
    })).rejects.toThrow();
    await service.updateOffer({
      actorAccountId: owner, idempotencyKey: "edit-offer-" + suffix,
      entityId: offerId, title: "Updated marketplace offer", description: "",
    });
    const editedOffer = await pool!.query(
      "SELECT title, description FROM referral_offers WHERE offer_id = $1::uuid",
      [offerId],
    );
    expect(editedOffer.rows[0]).toEqual({ title: "Updated marketplace offer", description: "" });

    await service.publishOffer({ actorAccountId: owner, idempotencyKey: "publish-offer-" + suffix, entityId: offerId });
    const exchangeId = await service.requestExchange({
      actorAccountId: requester, idempotencyKey: "request-exchange-" + suffix, entityId: offerId,
    });
    expect(await service.requestExchange({
      actorAccountId: requester, idempotencyKey: "request-exchange-" + suffix, entityId: offerId,
    })).toBe(exchangeId);
    await service.acceptExchange({ actorAccountId: owner, idempotencyKey: "accept-exchange-" + suffix, entityId: exchangeId });
    await service.startExchange({ actorAccountId: requester, idempotencyKey: "start-exchange-" + suffix, entityId: exchangeId });

    const outsider = await service.provisionAccount({
      authProvider: "market-test", verifiedSubjectId: "outsider-subject-" + suffix,
      handle: "market_out_" + suffix, displayName: "Unrelated participant",
    });
    await expect(service.confirmExchangeCompletion({
      actorAccountId: outsider, idempotencyKey: "confirm-exchange-outsider-" + suffix, entityId: exchangeId,
    })).rejects.toThrow(/not a participant/i);
    const afterRejectedConfirmation = await pool!.query(
      "SELECT exchange_status, owner_completion_confirmed_at, requester_completion_confirmed_at FROM exchanges WHERE exchange_id = $1::uuid",
      [exchangeId],
    );
    expect(afterRejectedConfirmation.rows[0]).toEqual({
      exchange_status: "in_progress",
      owner_completion_confirmed_at: null,
      requester_completion_confirmed_at: null,
    });

    const providerSource = "market-provider-source-" + suffix;
    await provisionSource(providerSource, "referral.attribution_verified");
    const evidence = await new PostgresEventStore(pg).ingest({
      subjectId: requester, eventType: "referral.attribution_verified", eventVersion: 1,
      occurredAt: new Date(Date.now() - 1000).toISOString(), source: "provider",
      sourceId: providerSource, sourceRecordId: "provider-ref-" + suffix,
      idempotencyKey: "provider-delivery-" + suffix, payloadDigest: "sha256-provider-" + suffix,
    });
    await expect(service.verifyProviderAttribution({
      actorAccountId: owner, idempotencyKey: "verify-attribution-owner-" + suffix,
      entityId: exchangeId, providerSourceId: providerSource,
      providerKey: "market-provider-" + suffix, providerReference: "ref-" + suffix,
      evidenceEventId: evidence.event.eventId,
    })).rejects.toThrow();
    await service.verifyProviderAttribution({
      actorAccountId: requester, idempotencyKey: "verify-attribution-" + suffix,
      entityId: exchangeId, providerSourceId: providerSource,
      providerKey: "market-provider-" + suffix, providerReference: "ref-" + suffix,
      evidenceEventId: evidence.event.eventId,
    });
    const state = await pool!.query(
      `SELECT e.exchange_status, a.attribution_status
       FROM exchanges e JOIN referral_attributions a ON a.exchange_id = e.exchange_id
       WHERE e.exchange_id = $1::uuid`,
      [exchangeId],
    );
    expect(state.rows[0]).toEqual({ exchange_status: "completed", attribution_status: "verified" });
    const audit = await pool!.query(
      "SELECT count(*)::int AS count FROM event_ledger WHERE subject_id = $1 AND source_id = $2",
      [requester, platformSource],
    );
    expect(audit.rows[0].count).toBe(4);
  }, 15_000);

  it("serializes concurrent duplicate marketplace commands and rejects a conflicting replay", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const platformSource = "market-race-" + suffix;
    await provisionPlatformSource(platformSource, ["account.created", "referral_offer.created"]);
    const service = new PostgresMarketplaceService({ pool: pg, platformSourceId: platformSource });
    const owner = await service.provisionAccount({
      authProvider: "market-race-test", verifiedSubjectId: "owner-" + suffix,
      handle: "race_owner_" + suffix, displayName: "Race test owner",
    });
    const program = await createTestProgram("race-provider-" + suffix, "race-program-" + suffix, "Concurrent command test");
    const input = {
      actorAccountId: owner,
      idempotencyKey: "race-create-" + suffix,
      programId: program,
      title: "Concurrent offer",
    };
    const [first, second] = await Promise.all([
      service.createOffer(input),
      service.createOffer(input),
    ]);
    expect(first).toBe(second);
    const persisted = await pool!.query(
      "SELECT count(*)::int AS count FROM referral_offers WHERE offer_id = $1::uuid",
      [first],
    );
    expect(persisted.rows[0].count).toBe(1);

    await expect(service.createOffer({
      ...input,
      title: "Conflicting replay",
    })).rejects.toThrow(/Idempotency key reused/);
    const commands = await pool!.query(
      "SELECT count(*)::int AS count FROM marketplace_command_idempotency WHERE actor_account_id = $1::uuid AND idempotency_key = $2",
      [owner, input.idempotencyKey],
    );
    expect(commands.rows[0].count).toBe(1);
  });

  it("enforces marketplace account, offer and exchange invariants in PostgreSQL", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const addAccount = async (prefix: string, handlePrefix: string, name: string) => {
      const result = await pool!.query(
        "INSERT INTO accounts (auth_provider, auth_subject_id, handle_normalized, display_name) VALUES ('test-idp', $1, $2, $3) RETURNING account_id",
        [prefix + suffix, handlePrefix + suffix, name],
      );
      return result.rows[0].account_id as string;
    };
    const owner = await addAccount("owner-", "owner_", "Offer owner");
    const requester = await addAccount("requester-", "requester_", "Requester");
    const program = await createTestProgram("provider-" + suffix, "program-" + suffix, "Test program");
    const offer = (await pool!.query(
      "INSERT INTO referral_offers (owner_account_id, program_id, title, offer_status, published_at, referral_url_ciphertext, encryption_key_ref) VALUES ($1, $2, 'Test offer', 'active', clock_timestamp(), decode('aabbcc', 'hex'), 'kms://test/key') RETURNING offer_id",
      [owner, program],
    )).rows[0].offer_id as string;
    const exchange = (await pool!.query(
      "INSERT INTO exchanges (offer_id, owner_account_id, requester_account_id) VALUES ($1, $2, $3) RETURNING exchange_id",
      [offer, owner, requester],
    )).rows[0].exchange_id as string;
    await expect(pool!.query(
      "INSERT INTO exchanges (offer_id, owner_account_id, requester_account_id) VALUES ($1, $2, $3)",
      [offer, owner, requester],
    )).rejects.toThrow();
    await pool!.query("UPDATE exchanges SET exchange_status = 'accepted' WHERE exchange_id = $1", [exchange]);
    await pool!.query("UPDATE exchanges SET exchange_status = 'in_progress' WHERE exchange_id = $1", [exchange]);
    await pool!.query("UPDATE exchanges SET exchange_status = 'completed' WHERE exchange_id = $1", [exchange]);
    const timestamps = await pool!.query("SELECT accepted_at, started_at, completed_at FROM exchanges WHERE exchange_id = $1", [exchange]);
    expect(timestamps.rows[0].accepted_at).not.toBeNull();
    expect(timestamps.rows[0].started_at).not.toBeNull();
    expect(timestamps.rows[0].completed_at).not.toBeNull();
    await expect(pool!.query("UPDATE exchanges SET exchange_status = 'accepted' WHERE exchange_id = $1", [exchange]))
      .rejects.toThrow(/invalid exchange status transition/);
    await expect(pool!.query(
      "INSERT INTO exchanges (offer_id, owner_account_id, requester_account_id) VALUES ($1, $2, $3)",
      [offer, requester, owner],
    )).rejects.toThrow(/exchange owner must match/);
  });

  it("accepts only provider-sourced attribution evidence for the matching exchange beneficiary", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const addAccount = async (prefix: string, handlePrefix: string, name: string) => {
      const result = await pool!.query(
        "INSERT INTO accounts (auth_provider, auth_subject_id, handle_normalized, display_name) VALUES ('test-idp', $1, $2, $3) RETURNING account_id",
        [prefix + suffix, handlePrefix + suffix, name],
      );
      return result.rows[0].account_id as string;
    };
    const owner = await addAccount("attr-owner-", "attr_owner_", "Attribution owner");
    const requester = await addAccount("attr-requester-", "attr_requester_", "Attribution requester");
    const program = await createTestProgram("attr-provider-" + suffix, "attr-program-" + suffix, "Attribution program");
    const offer = (await pool!.query(
      "INSERT INTO referral_offers (owner_account_id, program_id, title, offer_status, published_at) VALUES ($1, $2, 'Attribution offer', 'active', clock_timestamp()) RETURNING offer_id",
      [owner, program],
    )).rows[0].offer_id as string;
    const exchange = (await pool!.query(
      "INSERT INTO exchanges (offer_id, owner_account_id, requester_account_id) VALUES ($1, $2, $3) RETURNING exchange_id",
      [offer, owner, requester],
    )).rows[0].exchange_id as string;
    const sourceId = "it-attribution-" + suffix;
    await provisionSource(sourceId, "referral.attribution_received");
    const evidence = await new PostgresEventStore(pg).ingest({
      ...eventInput(sourceId, requester),
      eventType: "referral.attribution_received",
    });
    const insertAttribution = (beneficiary: string) => pool!.query(
      "INSERT INTO referral_attributions (exchange_id, beneficiary_account_id, program_id, provider_key, provider_reference, provider_source_id, evidence_event_id) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [exchange, beneficiary, program, "attr-provider-" + suffix, "external-" + suffix, sourceId, evidence.event.eventId],
    );
    await expect(insertAttribution(owner)).rejects.toThrow(/beneficiary and program must match/);
    await insertAttribution(requester);
    const row = await pool!.query("SELECT attribution_status FROM referral_attributions WHERE exchange_id = $1", [exchange]);
    expect(row.rows[0].attribution_status).toBe("received");
  });

  it("arbitrates concurrent duplicate event ingestion and creates exactly one event/outbox row", async () => {
    const sourceId = "it-concurrent-" + randomUUID();
    await provisionSource(sourceId);
    const input = eventInput(sourceId);
    const storeA = new PostgresEventStore(pg);
    const storeB = new PostgresEventStore(pg);
    const [a, b] = await Promise.all([storeA.ingest(input), storeB.ingest(input)]);
    expect(a.event.eventId).toBe(b.event.eventId);
    expect([a.inserted, b.inserted].filter(Boolean)).toHaveLength(1);
    const count = await pool!.query(
      "SELECT (SELECT count(*) FROM event_ledger WHERE source_id = $1) AS events, (SELECT count(*) FROM event_outbox WHERE event_id = (SELECT event_id FROM event_ledger WHERE source_id = $1)) AS outbox",
      [sourceId],
    );
    expect(Number(count.rows[0].events)).toBe(1);
    expect(Number(count.rows[0].outbox)).toBe(1);
  });

  it("rolls back event and outbox when lineage crosses subject boundaries", async () => {
    const sourceId = "it-lineage-" + randomUUID();
    await provisionSource(sourceId);
    const store = new PostgresEventStore(pg);
    const upstream = await store.ingest(eventInput(sourceId, "account-A"));
    const downstream = eventInput(sourceId, "account-B");
    await expect(store.ingest({ ...downstream, derivedFromEventIds: [upstream.event.eventId] })).rejects.toThrow(/lineage dependency/);
    const count = await pool!.query("SELECT count(*)::int AS count FROM event_ledger WHERE source_id = $1", [sourceId]);
    expect(count.rows[0].count).toBe(1);
  });

  it("serializes concurrent nonce claims and rejects changed-content nonce reuse", async () => {
    const sourceId = "it-nonce-" + randomUUID();
    await provisionSource(sourceId);
    const storeA = new PostgresEvidenceNonceStore(pg);
    const storeB = new PostgresEvidenceNonceStore(pg);
    const claim = {
      sourceId, nonce: "nonce-" + randomUUID(), deliveryId: "delivery-1",
      requestFingerprint: "a".repeat(64), expiresAt: new Date(Date.now() + 600_000),
    };
    const outcomes = await Promise.all([storeA.claim(claim), storeB.claim(claim)]);
    expect(outcomes.sort()).toEqual(["claimed", "same_delivery"]);
    await expect(storeA.claim({ ...claim, deliveryId: "delivery-attacker", requestFingerprint: "b".repeat(64) })).resolves.toBe("conflict");
  });

  it("lets competing outbox workers claim a row only once", async () => {
    const sourceId = "it-workers-" + randomUUID();
    await provisionSource(sourceId);
    const eventId = await createOutboxEvent(sourceId);
    const workerA = new PostgresOutboxWorker(pg, { deliver: async () => undefined }, { workerId: "worker-A", batchSize: 1 });
    const workerB = new PostgresOutboxWorker(pg, { deliver: async () => undefined }, { workerId: "worker-B", batchSize: 1 });
    const [batchA, batchB] = await Promise.all([workerA.claimBatch(), workerB.claimBatch()]);
    expect(batchA.length + batchB.length).toBe(1);
    const claimed = batchA[0] ?? batchB[0]!;
    expect(claimed.eventId).toBe(eventId);
    const owner = batchA.length ? workerA : workerB;
    expect(await owner.acknowledge(claimed)).toBe(true);
    expect(await owner.acknowledge(claimed)).toBe(false);
  });

  it("reclaims expired leases and rejects acknowledgements from the previous lease owner", async () => {
    const sourceId = "it-expired-lease-" + randomUUID();
    await provisionSource(sourceId);
    await createOutboxEvent(sourceId);
    const worker = new PostgresOutboxWorker(pg, { deliver: async () => undefined }, { workerId: "lease-test", batchSize: 1, leaseSeconds: 30 });
    const [first] = await worker.claimBatch();
    expect(first).toBeDefined();
    await pool!.query("UPDATE event_outbox SET locked_at = clock_timestamp() - interval '2 minutes' WHERE event_id = $1", [first!.eventId]);
    const [second] = await worker.claimBatch();
    expect(second).toBeDefined();
    expect(second!.leaseToken).not.toBe(first!.leaseToken);
    expect(await worker.acknowledge(first!)).toBe(false);
    expect(await worker.acknowledge(second!)).toBe(true);
  });

  it("runs ingestion, nonce replay checks and outbox delivery with least-privilege SQL grants", async () => {
    const sourceId = "it-limited-role-" + randomUUID();
    await provisionSource(sourceId);
    await pool!.query(`UPDATE event_outbox SET delivered_at = clock_timestamp(), locked_at = NULL,
      locked_by = NULL, lease_token = NULL WHERE delivered_at IS NULL AND dead_lettered_at IS NULL`);
    const limitedStore = new PostgresEventStore(limitedPg!);
    const input = eventInput(sourceId);
    const inserted = await limitedStore.ingest(input);
    expect(inserted.inserted).toBe(true);
    const replay = await limitedStore.ingest(input);
    expect(replay.inserted).toBe(false);
    expect(replay.event.eventId).toBe(inserted.event.eventId);

    const nonceStore = new PostgresEvidenceNonceStore(limitedPg!);
    const nonceInput = {
      sourceId, nonce: "limited-" + randomUUID(), deliveryId: "limited-delivery",
      requestFingerprint: "c".repeat(64), expiresAt: new Date(Date.now() + 600_000),
    };
    await expect(nonceStore.claim(nonceInput)).resolves.toBe("claimed");
    await expect(nonceStore.claim(nonceInput)).resolves.toBe("same_delivery");

    // The runtime principal may append evidence and operate outbox/nonce state,
    // but cannot administer source permissions or rewrite immutable ledger records.
    await expect(limitedPg!.connect().then(async client => {
      try { await client.query("UPDATE event_ledger SET payload_digest = 'tampered' WHERE event_id = $1::uuid", [inserted.event.eventId]); }
      finally { client.release(); }
    })).rejects.toThrow(/permission denied/);
    await expect(limitedPg!.connect().then(async client => {
      try { await client.query("UPDATE evidence_source_registry SET active = false WHERE source_id = $1", [sourceId]); }
      finally { client.release(); }
    })).rejects.toThrow(/permission denied/);
    await expect(limitedPg!.connect().then(async client => {
      try { await client.query("UPDATE event_outbox SET topic = 'attacker.topic' WHERE event_id = $1::uuid", [inserted.event.eventId]); }
      finally { client.release(); }
    })).rejects.toThrow(/permission denied/);

    const worker = new PostgresOutboxWorker(limitedPg!, { deliver: async () => undefined }, { workerId: "limited-worker", batchSize: 1 });
    const [message] = await worker.claimBatch();
    expect(message?.eventId).toBe(inserted.event.eventId);
    expect(await worker.acknowledge(message!)).toBe(true);
  });

  it("retries with backoff then moves exhausted deliveries to dead-letter", async () => {
    const sourceId = "it-dead-letter-" + randomUUID();
    await provisionSource(sourceId);
    await createOutboxEvent(sourceId);
    const worker = new PostgresOutboxWorker(pg, { deliver: async () => { throw new Error("sensitive provider payload must not persist"); } }, {
      workerId: "dead-letter-test", batchSize: 1, maxAttempts: 2, baseBackoffSeconds: 1, maxBackoffSeconds: 2,
    });
    const [first] = await worker.claimBatch();
    expect(first).toBeDefined();
    await expect(worker.reject(first!, new Error("sensitive provider payload must not persist"))).resolves.toBe("retry_scheduled");
    const persistedError = await pool!.query("SELECT last_error FROM event_outbox WHERE event_id = $1", [first!.eventId]);
    expect(persistedError.rows[0].last_error).not.toContain("sensitive");
    await pool!.query("UPDATE event_outbox SET available_at = clock_timestamp() - interval '1 second' WHERE event_id = $1", [first!.eventId]);
    const [second] = await worker.claimBatch();
    expect(second).toBeDefined();
    expect(second!.attempts).toBe(2);
    await expect(worker.reject(second!, new Error("still failing"))).resolves.toBe("dead_lettered");
    const state = await pool!.query("SELECT dead_lettered_at, delivered_at FROM event_outbox WHERE event_id = $1", [first!.eventId]);
    expect(state.rows[0].dead_lettered_at).not.toBeNull();
    expect(state.rows[0].delivered_at).toBeNull();
  });

  it("runs the complete marketplace lifecycle with column-scoped non-owner grants", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const platformSource = "limited-market-" + suffix;
    await provisionPlatformSource(platformSource, [
      "account.created", "referral_offer.created", "referral_offer.updated", "referral_offer.published",
      "exchange.requested", "exchange.accepted", "exchange.started", "exchange.completed", "exchange.completion_confirmed",
    ]);
    const service = new PostgresMarketplaceService({ pool: marketplacePg!, platformSourceId: platformSource });
    const owner = await service.provisionAccount({
      authProvider: "limited-market-test", verifiedSubjectId: "owner-" + suffix,
      handle: "limited_owner_" + suffix, displayName: "Limited owner",
    });
    const requester = await service.provisionAccount({
      authProvider: "limited-market-test", verifiedSubjectId: "requester-" + suffix,
      handle: "limited_req_" + suffix, displayName: "Limited requester",
    });
    const program = await createTestProgram("limited-provider-" + suffix, "limited-program-" + suffix, "Limited role program");
    const marketVariantId = await createTestMarketVariant(program);
    const offerId = await service.createOffer({
      actorAccountId: owner, idempotencyKey: "limited-create-" + suffix, programId: program, marketVariantId,
      title: "Limited role offer", referralUrlCiphertext: Buffer.from("ciphertext"),
      encryptionKeyRef: "kms://integration/limited-key",
    });
    await service.updateOffer({
      actorAccountId: owner, idempotencyKey: "limited-update-" + suffix,
      entityId: offerId, description: "Updated through the restricted role",
    });
    await service.publishOffer({
      actorAccountId: owner, idempotencyKey: "limited-publish-" + suffix, entityId: offerId,
    });
    const exchangeId = await service.requestExchange({
      actorAccountId: requester, idempotencyKey: "limited-request-" + suffix, entityId: offerId,
    });

    const ownerOffers = await service.listMyOffers({ accountId: owner });
    expect(ownerOffers.find(offer => offer.offerId === offerId)).toMatchObject({
      offerStatus: "active",
      closedAt: null,
    });
    expect(ownerOffers.find(offer => offer.offerId === offerId)?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await expect(service.listMyOffers({ accountId: requester })).resolves.toEqual([]);

    await service.acceptExchange({
      actorAccountId: owner, idempotencyKey: "limited-accept-" + suffix, entityId: exchangeId,
    });
    await service.startExchange({
      actorAccountId: requester, idempotencyKey: "limited-start-" + suffix, entityId: exchangeId,
    });

    // Both authenticated participants may inspect the referral after acceptance.
    // An unrelated active account must still be denied.
    const requesterReferral = await service.getReferralForExchange({ accountId: requester, exchangeId });
    expect(requesterReferral?.referralUrlCiphertext?.toString()).toBe("ciphertext");
    expect(requesterReferral?.encryptionKeyRef).toBe("kms://integration/limited-key");
    const ownerReferral = await service.getReferralForExchange({ accountId: owner, exchangeId });
    expect(ownerReferral?.referralUrlCiphertext?.toString()).toBe("ciphertext");
    expect(ownerReferral?.encryptionKeyRef).toBe("kms://integration/limited-key");
    const outsider = await service.provisionAccount({
      authProvider: "limited-market-test", verifiedSubjectId: "outsider-" + suffix,
      handle: "limited_outsider_" + suffix, displayName: "Unrelated account",
    });
    await expect(service.getReferralForExchange({ accountId: outsider, exchangeId })).resolves.toBeNull();

    const providerSource = "limited-provider-source-" + suffix;
    await provisionSource(providerSource, "referral.attribution_verified");
    const evidence = await new PostgresEventStore(pg).ingest({
      subjectId: requester, eventType: "referral.attribution_verified", eventVersion: 1,
      occurredAt: new Date().toISOString(), source: "provider", sourceId: providerSource,
      sourceRecordId: "verified-" + suffix, idempotencyKey: "verified-" + suffix,
      payloadDigest: "sha256:verified-" + suffix,
    });
    await service.verifyProviderAttribution({
      actorAccountId: requester, idempotencyKey: "limited-verify-" + suffix,
      entityId: exchangeId, providerSourceId: providerSource,
      providerKey: "limited-provider-" + suffix, providerReference: "external-" + suffix,
      evidenceEventId: evidence.event.eventId,
    });
    // A second exchange exercises manual two-party completion under the restricted runtime role.
    const manualExchangeId = await service.requestExchange({
      actorAccountId: requester, idempotencyKey: "manual-request-" + suffix, entityId: offerId,
    });
    await service.acceptExchange({
      actorAccountId: owner, idempotencyKey: "manual-accept-" + suffix, entityId: manualExchangeId,
    });
    await service.startExchange({
      actorAccountId: requester, idempotencyKey: "manual-start-" + suffix, entityId: manualExchangeId,
    });
    await service.confirmExchangeCompletion({
      actorAccountId: owner, idempotencyKey: "manual-owner-confirm-" + suffix, entityId: manualExchangeId,
    });
    const afterOwnerConfirmation = await service.listMyExchanges({ accountId: requester });
    expect(afterOwnerConfirmation.find(exchange => exchange.exchangeId === manualExchangeId)).toMatchObject({
      exchangeStatus: "in_progress", ownerCompletionConfirmed: true, requesterCompletionConfirmed: false,
    });
    await expect(service.cancelExchange({
      actorAccountId: requester, idempotencyKey: "manual-cancel-after-confirm-" + suffix, entityId: manualExchangeId,
    })).rejects.toThrow();
    await service.confirmExchangeCompletion({
      actorAccountId: requester, idempotencyKey: "manual-requester-confirm-" + suffix, entityId: manualExchangeId,
    });
    const afterBothConfirmations = await service.listMyExchanges({ accountId: requester });
    expect(afterBothConfirmations.find(exchange => exchange.exchangeId === manualExchangeId)).toMatchObject({
      exchangeStatus: "completed", ownerCompletionConfirmed: true, requesterCompletionConfirmed: true,
    });

    const offers = await service.listActiveOffers({ programId: program });
    expect(offers.some(offer => offer.offerId === offerId)).toBe(true);
    const exchanges = await service.listMyExchanges({ accountId: requester });
    expect(exchanges.find(exchange => exchange.exchangeId === exchangeId)?.exchangeStatus).toBe("completed");
    const manualExchange = exchanges.find(exchange => exchange.exchangeId === manualExchangeId);
    expect(manualExchange).toMatchObject({
      exchangeStatus: "completed", ownerCompletionConfirmed: true, requesterCompletionConfirmed: true,
    });

    const assertDenied = async (sql: string, values: unknown[] = []) => {
      const client = await marketplacePool!.connect();
      try { await expect(client.query(sql, values)).rejects.toThrow(/permission denied/); }
      finally { client.release(); }
    };
    const offerPrivileges = await marketplacePool!.query(`
      SELECT has_table_privilege(current_user, 'public.referral_offers', 'SELECT') AS table_select,
             has_column_privilege(current_user, 'public.referral_offers', 'referral_url_ciphertext', 'SELECT') AS ciphertext_select,
             has_column_privilege(current_user, 'public.referral_offers', 'updated_at', 'SELECT') AS updated_at_select,
             has_column_privilege(current_user, 'public.referral_offers', 'closed_at', 'SELECT') AS closed_at_select
    `);
    expect(offerPrivileges.rows[0]).toEqual({
      table_select: false, ciphertext_select: true, updated_at_select: true, closed_at_select: true,
    });
    await assertDenied("UPDATE referral_offers SET referral_url_ciphertext = $2 WHERE offer_id = $1::uuid", [offerId, Buffer.from("replacement")]);
    await assertDenied("UPDATE referral_offers SET referral_code_ciphertext = $2 WHERE offer_id = $1::uuid", [offerId, Buffer.from("replacement")]);
    await assertDenied("UPDATE referral_offers SET encryption_key_ref = 'attacker-key' WHERE offer_id = $1::uuid", [offerId]);
    await assertDenied("UPDATE exchanges SET owner_account_id = $2 WHERE exchange_id = $1::uuid", [exchangeId, requester]);
    await assertDenied("UPDATE exchanges SET requester_account_id = $2 WHERE exchange_id = $1::uuid", [exchangeId, owner]);
    await assertDenied("UPDATE marketplace_command_idempotency SET request_fingerprint = decode(repeat('00', 32), 'hex') WHERE actor_account_id = $1::uuid", [owner]);
    await assertDenied("UPDATE evidence_source_registry SET active = false WHERE source_id = $1", [providerSource]);
    await assertDenied("UPDATE event_ledger SET payload_digest = 'tampered' WHERE event_id = $1::uuid", [evidence.event.eventId]);
    await assertDenied("DELETE FROM referral_offers WHERE offer_id = $1::uuid", [offerId]);
    await assertDenied("SELECT * FROM event_outbox WHERE event_id = $1::uuid", [evidence.event.eventId]);
    await assertDenied("UPDATE event_outbox SET topic = 'changed' WHERE event_id = $1::uuid", [evidence.event.eventId]);
  }, 15_000);

  it("persists pause and close offer lifecycle events in PostgreSQL", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const platformSource = "offer-terminal-events-" + suffix;
    await provisionPlatformSource(platformSource, [
      "account.created", "referral_offer.created", "referral_offer.published",
      "referral_offer.paused", "referral_offer.closed",
    ]);
    const service = new PostgresMarketplaceService({ pool: pg, platformSourceId: platformSource });
    const owner = await service.provisionAccount({
      authProvider: "offer-terminal-test", verifiedSubjectId: "owner-" + suffix,
      handle: "terminal_owner_" + suffix, displayName: "Terminal lifecycle owner",
    });
    const program = await createTestProgram("terminal-provider-" + suffix, "terminal-program-" + suffix, "Terminal lifecycle program");
    const variant = await createTestMarketVariant(program);
    const offerId = await service.createOffer({
      actorAccountId: owner, idempotencyKey: "terminal-create-" + suffix,
      programId: program, marketVariantId: variant, title: "Synthetic terminal lifecycle offer",
      referralUrlCiphertext: Buffer.from("encrypted-terminal-lifecycle-" + suffix),
      encryptionKeyRef: "kms://integration/terminal-lifecycle",
    });
    await service.publishOffer({
      actorAccountId: owner, idempotencyKey: "terminal-publish-" + suffix, entityId: offerId,
    });

    await service.pauseOffer({
      actorAccountId: owner, idempotencyKey: "terminal-pause-" + suffix, entityId: offerId,
    });
    const paused = await service.listMyOffers({ accountId: owner });
    expect(paused.find(offer => offer.offerId === offerId)?.offerStatus).toBe("draft");
    expect((await service.listActiveOffers({ limit: 50, offset: 0 })).some(offer => offer.offerId === offerId)).toBe(false);

    await service.publishOffer({
      actorAccountId: owner, idempotencyKey: "terminal-republish-" + suffix, entityId: offerId,
    });
    await service.closeOffer({
      actorAccountId: owner, idempotencyKey: "terminal-close-" + suffix, entityId: offerId,
    });
    const closed = await service.listMyOffers({ accountId: owner });
    expect(closed.find(offer => offer.offerId === offerId)?.offerStatus).toBe("closed");
    expect((await service.listActiveOffers({ limit: 50, offset: 0 })).some(offer => offer.offerId === offerId)).toBe(false);

    const events = await pool!.query(
      "SELECT event_type FROM event_ledger WHERE subject_id=$1 ORDER BY occurred_at, event_id",
      [owner],
    );
    expect(events.rows.map(row => row.event_type)).toEqual(expect.arrayContaining([
      "referral_offer.paused", "referral_offer.closed",
    ]));
  }, 20_000);

  it("excludes every provider already present in My Referrals across legacy referral sources", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const platformSource = "my-referrals-filter-" + suffix;
    await provisionPlatformSource(platformSource, [
      "account.created", "referral_offer.created", "referral_offer.published",
    ]);
    const service = new PostgresMarketplaceService({ pool: pg, platformSourceId: platformSource });
    const viewer = await service.provisionAccount({
      authProvider: "my-referrals-test", verifiedSubjectId: "viewer-" + suffix,
      handle: "myref_view_" + suffix, displayName: "My Referrals viewer",
    });
    const seller = await service.provisionAccount({
      authProvider: "my-referrals-test", verifiedSubjectId: "seller-" + suffix,
      handle: "myref_sell_" + suffix, displayName: "Offer owner",
    });
    const emptyViewer = await service.provisionAccount({
      authProvider: "my-referrals-test", verifiedSubjectId: "empty-" + suffix,
      handle: "myref_empty_" + suffix, displayName: "Empty My Referrals",
    });

    const programA = await createTestProgram("myref-provider-a-" + suffix, "program-a-" + suffix, "Provider A");
    const programB = await createTestProgram("myref-provider-b-" + suffix, "program-b-" + suffix, "Provider B");
    const programC = await createTestProgram("myref-provider-c-" + suffix, "program-c-" + suffix, "Provider C");
    const variantA = await createTestMarketVariant(programA);
    const variantB = await createTestMarketVariant(programB);
    const variantC = await createTestMarketVariant(programC);

    // A draft in My Referrals counts as membership and excludes all offers for provider A.
    await service.createOffer({
      actorAccountId: viewer, idempotencyKey: "myref-own-a-" + suffix,
      programId: programA, marketVariantId: variantA, title: "My Provider A referral",
    });
    // Existing public-directory entries also count until the old write path is retired.
    const providerB = await pool!.query("SELECT provider_id FROM referral_programs WHERE program_id=$1::uuid", [programB]);
    await pool!.query(
      "INSERT INTO public_referrals (owner_account_id, provider_id, market_variant_id, title, category, description, referral_url_ciphertext, encryption_key_ref, status) " +
      "VALUES ($1::uuid, $2::uuid, $3::uuid, 'My Provider B referral', 'Finanse', '', $4::bytea, 'kms://integration/my-referrals', 'pending_review')",
      [viewer, providerB.rows[0].provider_id, variantB, Buffer.from("encrypted-test-secret")],
    );

    const sellerOfferA = await service.createOffer({
      actorAccountId: seller, idempotencyKey: "myref-seller-a-" + suffix,
      programId: programA, marketVariantId: variantA, title: "Seller offer A",
      referralUrlCiphertext: Buffer.from("encrypted-seller-a-" + suffix),
      encryptionKeyRef: "kms://integration/my-referrals",
    });
    const sellerOfferB = await service.createOffer({
      actorAccountId: seller, idempotencyKey: "myref-seller-b-" + suffix,
      programId: programB, marketVariantId: variantB, title: "Seller offer B",
      referralUrlCiphertext: Buffer.from("encrypted-seller-b-" + suffix),
      encryptionKeyRef: "kms://integration/my-referrals",
    });
    const sellerOfferC = await service.createOffer({
      actorAccountId: seller, idempotencyKey: "myref-seller-c-" + suffix,
      programId: programC, marketVariantId: variantC, title: "Seller offer C",
      referralUrlCiphertext: Buffer.from("encrypted-seller-c-" + suffix),
      encryptionKeyRef: "kms://integration/my-referrals",
    });
    for (const [offerId, key] of [[sellerOfferA, "a"], [sellerOfferB, "b"], [sellerOfferC, "c"]] as const) {
      await service.publishOffer({
        actorAccountId: seller, idempotencyKey: "myref-publish-" + key + "-" + suffix,
        entityId: offerId,
      });
    }

    const memberships = await pool!.query(
      "SELECT count(*)::int AS count FROM account_referral_provider_memberships WHERE account_id=$1::uuid",
      [viewer],
    );
    expect(memberships.rows[0].count).toBe(2);

    const personalized = await service.listActiveOffers({ viewerAccountId: viewer, limit: 50, offset: 0 });
    expect(personalized.some(offer => offer.offerId === sellerOfferA)).toBe(false);
    expect(personalized.some(offer => offer.offerId === sellerOfferB)).toBe(false);
    expect(personalized.some(offer => offer.offerId === sellerOfferC)).toBe(true);
    const emptyLibrary = await service.listActiveOffers({ viewerAccountId: emptyViewer, limit: 50, offset: 0 });
    expect(emptyLibrary.map(offer => offer.offerId)).toEqual(expect.arrayContaining([sellerOfferA, sellerOfferB, sellerOfferC]));
    const anonymous = await service.listActiveOffers({ limit: 50, offset: 0 });
    expect(anonymous.map(offer => offer.offerId)).toEqual(expect.arrayContaining([sellerOfferA, sellerOfferB, sellerOfferC]));
  }, 15_000);

  it("keeps provider proposals private until admin approval, then exposes only approved variants for offers", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const platformSource = "provider-proposal-platform-" + suffix;
    await provisionPlatformSource(platformSource, ["account.created", "referral_offer.created", "referral_offer.published"]);
    const marketplace = new PostgresMarketplaceService({ pool: pg, platformSourceId: platformSource });
    const submitter = await marketplace.provisionAccount({
      authProvider: "provider-proposal-test", verifiedSubjectId: "submitter-" + suffix,
      handle: "proposal_submit_" + suffix, displayName: "Proposal submitter",
    });
    const viewer = await marketplace.provisionAccount({
      authProvider: "provider-proposal-test", verifiedSubjectId: "viewer-" + suffix,
      handle: "proposal_viewer_" + suffix, displayName: "Other user",
    });
    const admin = await marketplace.provisionAccount({
      authProvider: "provider-proposal-test", verifiedSubjectId: "admin-" + suffix,
      handle: "proposal_admin_" + suffix, displayName: "Catalog admin",
    });
    await pool!.query(
      "INSERT INTO marketplace_admin_accounts (account_id) VALUES ($1::uuid)",
      [admin],
    );
    const catalog = new PostgresProviderCatalogService(pg);
    const hostname = "referral-" + suffix + ".example.com";
    const proposalInput = {
      accountId: submitter,
      idempotencyKey: "proposal-submit-" + suffix,
      providerName: "Example Referral " + suffix,
      providerCategory: "Financial services",
      officialWebsite: "https://" + hostname + "/referral-program",
      programName: "Invite friends " + suffix,
      countryMarkets: [{
        countryCode: "PL", locale: "pl-PL", currency: "PLN",
        rewardType: "cash", rewardValue: "50 PLN",
        rewardDescription: "Bonus after a qualifying referral",
      }],
      companyDescription: "A test provider used to validate the private approval workflow.",
      referralMechanics: "An invited customer registers through a referral link and completes the required qualifying action.",
      eligibilityAndConditions: "New customers only; reward is granted after verification.",
      termsUrl: "https://" + hostname + "/terms",
      evidenceUrls: ["https://" + hostname + "/help/referrals"],
      submitterNote: "Automated integration test proposal",
    };
    const proposalId = await catalog.submitProposal(proposalInput);
    expect(await catalog.submitProposal(proposalInput)).toBe(proposalId);
    await expect(catalog.submitProposal({
      ...proposalInput, providerName: "Changed content with same key",
    })).rejects.toThrow(/idempotency key.*different request content/i);

    // One slot remains. Concurrent submissions from the same account must
    // serialize so exactly one can consume it and the other is rejected.
    const concurrentSubmissions = await Promise.allSettled([1, 2].map(index => catalog.submitProposal({
      ...proposalInput,
      idempotencyKey: "proposal-concurrent-" + suffix + "-" + index,
      providerName: "Concurrent Provider " + index + " " + suffix,
      officialWebsite: "https://concurrent-" + index + "-" + suffix + ".example.com",
      programName: "Concurrent program " + index + " " + suffix,
    })));
    expect(concurrentSubmissions.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(concurrentSubmissions.filter(result => result.status === "rejected")).toHaveLength(1);

    expect(await catalog.listMyProposals(submitter)).toHaveLength(2);
    expect(await catalog.listMyProposals(viewer)).toHaveLength(0);
    expect(await catalog.listAdminProposals()).toEqual(
      expect.arrayContaining([expect.objectContaining({ proposalId, status: "pending_review" })]),
    );
    expect((await catalog.listCatalog()).some(provider => provider.providerName === "Example Referral " + suffix)).toBe(false);

    const decision = await catalog.decideProposal({
      actorAccountId: admin, proposalId, decision: "approve",
      note: "Verified by automated integration test",
    });
    expect(decision.providerId).toBeTruthy();
    const approvedCatalog = await catalog.listCatalog();
    const approvedProvider = approvedCatalog.find(provider => provider.providerId === decision.providerId);
    expect(approvedProvider?.programs).toHaveLength(1);
    const approvedProgram = approvedProvider!.programs[0]!;
    expect(approvedProgram.variants).toHaveLength(1);
    expect(approvedProgram.variants[0]).toMatchObject({
      countryCode: "PL", locale: "pl-PL", currency: "PLN",
      eligibilitySummary: "New customers only; reward is granted after verification.",
    });

    const offerId = await marketplace.createOffer({
      actorAccountId: submitter,
      idempotencyKey: "proposal-offer-" + suffix,
      programId: approvedProgram.programId,
      marketVariantId: approvedProgram.variants[0]!.variantId,
      title: "Approved provider offer",
      referralUrlCiphertext: Buffer.from("encrypted-referral-url"),
      encryptionKeyRef: "kms://integration/provider-proposal-key",
    });
    await marketplace.publishOffer({
      actorAccountId: submitter, idempotencyKey: "publish-proposal-offer-" + suffix, entityId: offerId,
    });
    const activeOffers = await marketplace.listActiveOffers({ programId: approvedProgram.programId });
    expect(activeOffers.some(offer => offer.offerId === offerId)).toBe(true);

    const secondSubmitter = await marketplace.provisionAccount({
      authProvider: "provider-proposal-test", verifiedSubjectId: "second-submitter-" + suffix,
      handle: "proposal_second_" + suffix, displayName: "Second submitter",
    });
    await expect(catalog.submitProposal({
      accountId: secondSubmitter,
      idempotencyKey: "proposal-duplicate-domain-" + suffix,
      providerName: "Duplicate domain " + suffix,
      providerCategory: "Financial services",
      officialWebsite: "https://www." + hostname + "/another/path",
      programName: "Different program " + suffix,
      countryMarkets: [{
        countryCode: "PL", locale: "pl-PL", currency: "PLN",
        rewardType: "cash", rewardValue: "10 PLN", rewardDescription: "Test reward",
      }],
      companyDescription: "Another test provider using an already approved domain.",
      referralMechanics: "A customer signs up through the referral link and completes a qualifying purchase.",
      eligibilityAndConditions: "New customers only; identity verification is required.",
      evidenceUrls: [],
    })).rejects.toThrow(/domain is already listed/i);
  }, 30_000);
});

afterAll(async () => {
  await marketplacePool?.end();
  await limitedPool?.end();
  if (pool) {
    for (const roleName of [runtimeRoleName]) {
      try {
        await pool.query(`DROP OWNED BY ${roleName}`);
        await pool.query(`DROP ROLE ${roleName}`);
      } catch (error) {
        // If the hosted provider prevents DROP ROLE, revoke the temporary login
        // capability so a failed cleanup never leaves a usable test credential.
        try {
          await pool.query(`ALTER ROLE ${roleName} NOLOGIN PASSWORD NULL`);
        } catch (disableError) {
          console.warn("Could not disable temporary least-privilege test role:", disableError instanceof Error ? disableError.message : "unknown disable error");
        }
        console.warn("Could not remove temporary least-privilege test role:", error instanceof Error ? error.message : "unknown cleanup error");
      }
    }
    await pool.end();
  }
});