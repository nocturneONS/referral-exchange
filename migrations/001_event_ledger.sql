-- Referral Exchange durable event ledger and transactional outbox.
-- Apply only after reviewing account IDs, retention policy and runtime DB roles.

CREATE TABLE IF NOT EXISTS event_type_registry (
  event_type text NOT NULL,
  event_version integer NOT NULL CHECK (event_version > 0),
  evidence_domain text NOT NULL CHECK (evidence_domain IN (
    'exchange_behavior', 'exchange_integrity', 'referral_integrity',
    'account_lifecycle', 'account_integrity'
  )),
  correction_allowed boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (event_type, event_version),
  UNIQUE (event_type, event_version, evidence_domain)
);
INSERT INTO event_type_registry (event_type, event_version, evidence_domain, correction_allowed)
VALUES
  ('exchange.created', 1, 'exchange_behavior', true),
  ('exchange.completed', 1, 'exchange_integrity', true),
  ('exchange.reversed', 1, 'exchange_integrity', false),
  ('referral.attributed', 1, 'referral_integrity', true),
  ('account.created', 1, 'account_lifecycle', true),
  ('account.verification_changed', 1, 'account_integrity', true)
ON CONFLICT (event_type, event_version) DO NOTHING;

-- Stores secret-manager references only, never raw HMAC key material.
CREATE TABLE IF NOT EXISTS evidence_source_registry (
  source_id text PRIMARY KEY,
  source_type text NOT NULL CHECK (source_type IN ('platform', 'provider', 'moderator', 'migration')),
  auth_method text NOT NULL CHECK (auth_method IN ('hmac_sha256', 'mtls', 'platform_internal')),
  secret_ref text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((auth_method = 'hmac_sha256' AND secret_ref IS NOT NULL) OR auth_method <> 'hmac_sha256')
);
CREATE TABLE IF NOT EXISTS evidence_source_event_permissions (
  source_id text NOT NULL REFERENCES evidence_source_registry(source_id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  event_version integer NOT NULL,
  PRIMARY KEY (source_id, event_type, event_version),
  FOREIGN KEY (event_type, event_version) REFERENCES event_type_registry(event_type, event_version) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS event_ledger (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id text NOT NULL,
  actor_id text,
  event_type text NOT NULL,
  event_version integer NOT NULL,
  evidence_domain text NOT NULL,
  source text NOT NULL CHECK (source IN ('platform', 'provider', 'moderator', 'migration')),
  source_id text NOT NULL REFERENCES evidence_source_registry(source_id) ON DELETE RESTRICT,
  source_record_id text NOT NULL,
  idempotency_key text NOT NULL,
  content_fingerprint bytea NOT NULL,
  payload_digest text NOT NULL,
  payload_ref text,
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  corrects_event_id uuid REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version > 0),
  FOREIGN KEY (event_type, event_version, evidence_domain)
    REFERENCES event_type_registry(event_type, event_version, evidence_domain),
  UNIQUE (source_id, idempotency_key),
  UNIQUE (source_id, source_record_id),
  CHECK (corrects_event_id IS NULL OR corrects_event_id <> event_id)
);
CREATE INDEX IF NOT EXISTS event_ledger_subject_time_idx ON event_ledger (subject_id, occurred_at DESC, event_id);
CREATE INDEX IF NOT EXISTS event_ledger_type_time_idx ON event_ledger (event_type, occurred_at DESC);

CREATE TABLE IF NOT EXISTS event_lineage (
  event_id uuid NOT NULL REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  upstream_event_id uuid NOT NULL REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  PRIMARY KEY (event_id, upstream_event_id),
  CHECK (event_id <> upstream_event_id)
);
CREATE INDEX IF NOT EXISTS event_lineage_upstream_idx ON event_lineage (upstream_event_id);

CREATE TABLE IF NOT EXISTS event_outbox (
  outbox_id bigserial PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  topic text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_at timestamptz,
  delivered_at timestamptz,
  last_error text
);
CREATE INDEX IF NOT EXISTS event_outbox_pending_idx
  ON event_outbox (available_at, outbox_id) WHERE delivered_at IS NULL;

CREATE OR REPLACE FUNCTION reject_immutable_ledger_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; write a correction/reversal event instead', TG_TABLE_NAME;
END;
$$;
DROP TRIGGER IF EXISTS event_ledger_append_only ON event_ledger;
CREATE TRIGGER event_ledger_append_only BEFORE UPDATE OR DELETE ON event_ledger
FOR EACH ROW EXECUTE FUNCTION reject_immutable_ledger_mutation();
DROP TRIGGER IF EXISTS event_lineage_append_only ON event_lineage;
CREATE TRIGGER event_lineage_append_only BEFORE UPDATE OR DELETE ON event_lineage
FOR EACH ROW EXECUTE FUNCTION reject_immutable_ledger_mutation();

CREATE OR REPLACE FUNCTION validate_event_lineage_subject()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_subject text; upstream_subject text;
BEGIN
  SELECT subject_id INTO event_subject FROM event_ledger WHERE event_id = NEW.event_id;
  SELECT subject_id INTO upstream_subject FROM event_ledger WHERE event_id = NEW.upstream_event_id;
  IF event_subject IS NULL OR upstream_subject IS NULL OR event_subject <> upstream_subject THEN
    RAISE EXCEPTION 'event lineage must reference existing events for the same subject';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS event_lineage_same_subject ON event_lineage;
CREATE TRIGGER event_lineage_same_subject BEFORE INSERT ON event_lineage
FOR EACH ROW EXECUTE FUNCTION validate_event_lineage_subject();

CREATE OR REPLACE FUNCTION validate_event_correction()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_subject text; target_allowed boolean;
BEGIN
  IF NEW.corrects_event_id IS NULL THEN RETURN NEW; END IF;
  SELECT e.subject_id, t.correction_allowed INTO target_subject, target_allowed
  FROM event_ledger e
  JOIN event_type_registry t ON t.event_type = e.event_type AND t.event_version = e.event_version
  WHERE e.event_id = NEW.corrects_event_id;
  IF target_subject IS NULL OR target_subject <> NEW.subject_id OR target_allowed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'correction target must exist, belong to the same subject and permit corrections';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS event_ledger_valid_correction ON event_ledger;
CREATE TRIGGER event_ledger_valid_correction BEFORE INSERT ON event_ledger
FOR EACH ROW EXECUTE FUNCTION validate_event_correction();

-- Runtime role grants are intentionally omitted: operators must select role names
-- and grant only SELECT/INSERT on the ledger plus narrowly scoped source-registry reads.
