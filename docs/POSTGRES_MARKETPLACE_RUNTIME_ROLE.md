# PostgreSQL Marketplace API runtime role

## Purpose and boundary

This is the column-scoped grant contract for `PostgresMarketplaceService`.
It is separate from the event-ingestion/outbox worker role. The service currently
uses one injected pool for marketplace commands and platform-event appends, so
the role includes the minimum shared ledger/outbox INSERT and registry-read
permissions needed by those transactions.

The application role can provision accounts, create and edit offer metadata,
publish/pause/close offers, create and transition exchanges, verify provider
attribution, and read public offers / the caller's exchange history.

It cannot:
- read or update encrypted referral URL/code ciphertext;
- update account identity/status or referral-program configuration;
- administer provider/platform source registries or event permissions;
- update/delete event-ledger records or rewrite outbox messages;
- update/delete attribution evidence or command-idempotency identity fields.

The generated `referral_offers.has_referral_secret` flag allows publish checks
without granting SELECT on ciphertext columns. Migration
`006_marketplace_runtime_support.sql` adds it to databases where migration
003 was already applied; migration 003 also defines it for fresh installs.

## Provisioning

Create a NOLOGIN group role using a deployment-specific name, apply the grants
below, then grant membership to the application login principal. Do not put
login passwords or provider/database secrets in migrations or this repository.
The login principal and connection credentials are provisioned by the deployment
secret manager.

```sql
CREATE ROLE referral_exchange_marketplace_runtime NOLOGIN;
GRANT USAGE ON SCHEMA public TO referral_exchange_marketplace_runtime;

GRANT SELECT (account_id, account_status, auth_provider, auth_subject_id, handle_normalized),
  INSERT (auth_provider, auth_subject_id, handle_normalized, display_name)
  ON accounts TO referral_exchange_marketplace_runtime;

GRANT SELECT (program_id, program_status, program_name, provider_key)
  ON referral_programs TO referral_exchange_marketplace_runtime;

GRANT SELECT (offer_id, owner_account_id, program_id, offer_status, title, description,
    reward_summary, created_at, published_at, has_referral_secret),
  INSERT (owner_account_id, program_id, title, description, reward_summary,
    referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref),
  UPDATE (title, description, reward_summary, offer_status, published_at, closed_at, updated_at)
  ON referral_offers TO referral_exchange_marketplace_runtime;

GRANT SELECT (exchange_id, offer_id, owner_account_id, requester_account_id,
    exchange_status, created_at, updated_at),
  INSERT (offer_id, owner_account_id, requester_account_id),
  UPDATE (exchange_status)
  ON exchanges TO referral_exchange_marketplace_runtime;

GRANT INSERT (exchange_id, beneficiary_account_id, program_id, provider_key,
    provider_reference, provider_source_id, evidence_event_id, attribution_status, verified_at)
  ON referral_attributions TO referral_exchange_marketplace_runtime;

GRANT SELECT (actor_account_id, idempotency_key, request_fingerprint, command_type,
    result_entity_type, result_entity_id),
  INSERT (actor_account_id, idempotency_key, command_type, request_fingerprint, result_entity_type),
  UPDATE (result_entity_id)
  ON marketplace_command_idempotency TO referral_exchange_marketplace_runtime;

GRANT SELECT (event_type, event_version, evidence_domain, active)
  ON event_type_registry TO referral_exchange_marketplace_runtime;
GRANT SELECT (source_id, source_type, active)
  ON evidence_source_registry TO referral_exchange_marketplace_runtime;
GRANT SELECT (source_id, event_type, event_version)
  ON evidence_source_event_permissions TO referral_exchange_marketplace_runtime;

GRANT SELECT (event_id, source_id, idempotency_key, source_record_id, content_fingerprint,
    subject_id, evidence_domain, event_type, source),
  INSERT (subject_id, actor_id, event_type, event_version, evidence_domain, source,
    source_id, source_record_id, idempotency_key, content_fingerprint, payload_digest,
    occurred_at, schema_version)
  ON event_ledger TO referral_exchange_marketplace_runtime;

GRANT INSERT (event_id, topic, payload)
  ON event_outbox TO referral_exchange_marketplace_runtime;
GRANT USAGE, SELECT ON SEQUENCE event_outbox_outbox_id_seq
  TO referral_exchange_marketplace_runtime;

-- Replace this with the deployment's pre-created login role:
GRANT referral_exchange_marketplace_runtime TO referral_exchange_app_login;
```

The role deliberately receives no grants on `event_lineage`, nonce tables,
or outbox lease/retry columns. Those belong to the separate evidence-ingestion
and outbox-worker roles. It receives no UPDATE grant on `referral_attributions`;
verification is insert-only in the current service contract.

## Dedicated Neon test project

The migrations and NOLOGIN group role have been applied to the dedicated
`referral-exchange-test` project (database `neondb`). The project currently has
one default branch named `production`; this is the test project, not a production
environment. Migrations 001–006 are present, including the backfill of
`referral_offer.updated` permission for existing active platform sources.

The role `referral_exchange_marketplace_runtime` exists as `NOLOGIN` and has
the grants above. The grants were tested on a temporary Neon branch using a
disposable non-owner login with the same column permissions. Positive marketplace
operations and provider-backed completion succeeded; ciphertext reads, ledger
and source-registry mutation, outbox mutation, and offer deletion were denied.
The temporary branch and its disposable login were discarded with the branch.

No application login principal has been created or granted membership yet.
Do not connect the application using the database owner. When the hosting runtime
is selected, create a dedicated login principal and grant it membership in this
NOLOGIN role; keep its password in the deployment secret manager.

## Integration proof

The PostgreSQL integration suite creates a separate disposable non-owner login
principal for the Marketplace API (without inheriting worker grants) and exercises:
- account provisioning and platform event append;
- offer create, metadata update and publish;
- exchange request, accept and start;
- provider-evidence-backed attribution verification and completion;
- public offer and private exchange reads;
- denied ciphertext SELECT/UPDATE, source-registry UPDATE, ledger UPDATE,
  and offer DELETE.

The automated suite proves the current SQL contract against the CI PostgreSQL
service. The dedicated Neon test project has separately been migrated and its
grant contract manually exercised on an isolated Neon branch. Repeat the
integration suite against the final hosting database before production rollout.
