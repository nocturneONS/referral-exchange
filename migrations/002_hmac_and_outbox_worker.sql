-- HMAC delivery replay protection and durable outbox leases.
-- Apply after 001_event_ledger.sql. Raw HMAC secrets remain in an external secret manager.

CREATE TABLE IF NOT EXISTS evidence_delivery_nonces (
  source_id text NOT NULL REFERENCES evidence_source_registry(source_id) ON DELETE RESTRICT,
  nonce text NOT NULL,
  delivery_id text NOT NULL,
  request_fingerprint bytea NOT NULL CHECK (octet_length(request_fingerprint) = 32),
  first_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (source_id, nonce),
  CHECK (length(nonce) BETWEEN 1 AND 128),
  CHECK (length(delivery_id) BETWEEN 1 AND 200),
  CHECK (expires_at > first_seen_at)
);
CREATE INDEX IF NOT EXISTS evidence_delivery_nonces_expiry_idx
  ON evidence_delivery_nonces (expires_at);

ALTER TABLE event_outbox
  ADD COLUMN IF NOT EXISTS lease_token uuid,
  ADD COLUMN IF NOT EXISTS locked_by text,
  ADD COLUMN IF NOT EXISTS dead_lettered_at timestamptz;
CREATE INDEX IF NOT EXISTS event_outbox_lease_idx
  ON event_outbox (locked_at) WHERE delivered_at IS NULL AND dead_lettered_at IS NULL;

-- Run periodically with a narrowly privileged maintenance role. Expired nonce rows
-- are safe to delete only after the accepted timestamp tolerance + retry horizon.
-- DELETE FROM evidence_delivery_nonces WHERE expires_at < clock_timestamp();
