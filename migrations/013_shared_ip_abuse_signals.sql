-- Privacy-preserving shared-IP correlation for abuse risk scoring.
-- Only HMAC-SHA-256 fingerprints are stored; raw IP addresses are never persisted.
-- Keyed fingerprints remain pseudonymous personal data and require short retention.

CREATE TABLE IF NOT EXISTS account_ip_observations (
  account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE CASCADE,
  ip_fingerprint bytea NOT NULL CHECK (octet_length(ip_fingerprint) = 32),
  first_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_count bigint NOT NULL DEFAULT 1 CHECK (request_count > 0),
  PRIMARY KEY (account_id, ip_fingerprint)
);
CREATE INDEX IF NOT EXISTS account_ip_observations_fingerprint_recent_idx
  ON account_ip_observations (ip_fingerprint, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS account_risk_assessments (
  account_id uuid PRIMARY KEY REFERENCES accounts(account_id) ON DELETE CASCADE,
  risk_score smallint NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  risk_level text NOT NULL CHECK (risk_level IN ('low', 'review', 'step_up')),
  signals jsonb NOT NULL DEFAULT '{}'::jsonb,
  evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS account_risk_assessments_level_idx
  ON account_risk_assessments (risk_level, evaluated_at DESC);

CREATE TABLE IF NOT EXISTS abuse_detection_config (
  config_key text PRIMARY KEY CHECK (config_key = 'default'),
  review_accounts_1h integer NOT NULL DEFAULT 3 CHECK (review_accounts_1h >= 2),
  step_up_accounts_1h integer NOT NULL DEFAULT 5 CHECK (step_up_accounts_1h > review_accounts_1h),
  review_accounts_24h integer NOT NULL DEFAULT 5 CHECK (review_accounts_24h >= 2),
  step_up_accounts_24h integer NOT NULL DEFAULT 8 CHECK (step_up_accounts_24h > review_accounts_24h),
  review_accounts_7d integer NOT NULL DEFAULT 8 CHECK (review_accounts_7d >= 2),
  step_up_accounts_7d integer NOT NULL DEFAULT 12 CHECK (step_up_accounts_7d > review_accounts_7d),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO abuse_detection_config (config_key) VALUES ('default')
ON CONFLICT (config_key) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.account_ip_observations
  TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.account_risk_assessments
  TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.abuse_detection_config
  TO referral_exchange_marketplace_runtime;
