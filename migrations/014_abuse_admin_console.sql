-- Administrator access, abuse case review and auditable threshold changes.
-- Admin access is granted explicitly to marketplace account IDs by the database owner.
CREATE TABLE IF NOT EXISTS marketplace_admin_accounts (
  account_id uuid PRIMARY KEY REFERENCES accounts(account_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NULL REFERENCES accounts(account_id) ON DELETE SET NULL
);

ALTER TABLE account_risk_assessments
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'unreviewed'
    CHECK (review_status IN ('unreviewed', 'reviewed', 'false_positive', 'escalated')),
  ADD COLUMN IF NOT EXISTS admin_review_note text NULL,
  ADD COLUMN IF NOT EXISTS admin_reviewed_by uuid NULL REFERENCES accounts(account_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS admin_reviewed_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS account_risk_assessments_review_status_idx
  ON account_risk_assessments (review_status, evaluated_at DESC);

CREATE TABLE IF NOT EXISTS abuse_admin_audit_log (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_account_id uuid NOT NULL REFERENCES marketplace_admin_accounts(account_id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('config.updated', 'account.reviewed')),
  target_account_id uuid NULL REFERENCES accounts(account_id) ON DELETE SET NULL,
  before_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  after_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS abuse_admin_audit_log_created_idx
  ON abuse_admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS abuse_admin_audit_log_target_idx
  ON abuse_admin_audit_log (target_account_id, created_at DESC);


CREATE TABLE IF NOT EXISTS account_risk_assessment_history (
  history_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE CASCADE,
  risk_score smallint NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  risk_level text NOT NULL CHECK (risk_level IN ('low', 'review', 'step_up')),
  signals jsonb NOT NULL DEFAULT '{}'::jsonb,
  evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS account_risk_assessment_history_account_idx
  ON account_risk_assessment_history (account_id, evaluated_at DESC);
GRANT SELECT, INSERT ON TABLE public.account_risk_assessment_history
  TO referral_exchange_marketplace_runtime;

GRANT SELECT ON TABLE public.marketplace_admin_accounts TO referral_exchange_marketplace_runtime;
GRANT SELECT, UPDATE ON TABLE public.account_risk_assessments TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT ON TABLE public.abuse_admin_audit_log TO referral_exchange_marketplace_runtime;
GRANT USAGE, SELECT ON SEQUENCE public.abuse_admin_audit_log_audit_id_seq TO referral_exchange_marketplace_runtime;
GRANT USAGE, SELECT ON SEQUENCE public.account_risk_assessment_history_history_id_seq TO referral_exchange_marketplace_runtime;
GRANT UPDATE ON TABLE public.abuse_detection_config TO referral_exchange_marketplace_runtime;
