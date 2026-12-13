-- Provider-scoped external subject mapping.
-- Raw provider account/customer identifiers are never stored; only keyed digests are retained.
-- Provision mappings through a trusted operator workflow, never from callback payloads.

CREATE TABLE IF NOT EXISTS provider_subject_mappings (
  source_id text NOT NULL REFERENCES evidence_source_registry(source_id) ON DELETE RESTRICT,
  external_subject_digest bytea NOT NULL CHECK (octet_length(external_subject_digest) = 32),
  account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  mapping_status text NOT NULL DEFAULT 'active'
    CHECK (mapping_status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (source_id, external_subject_digest)
);

CREATE INDEX IF NOT EXISTS provider_subject_mappings_account_idx
  ON provider_subject_mappings (account_id, source_id);

-- The runtime can resolve existing mappings but cannot create, alter, or revoke them.
GRANT SELECT ON TABLE public.provider_subject_mappings
  TO referral_exchange_marketplace_runtime;
