-- Provider catalog, approved market variants and private provider proposals.
-- Legacy provider keys are backfilled as unverified and are NOT approved for new offers.
CREATE TABLE IF NOT EXISTS referral_providers (
  provider_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL UNIQUE CHECK (length(trim(provider_key)) BETWEEN 1 AND 120),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 160),
  official_website text,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'active', 'paused', 'retired', 'legacy_unverified')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_at timestamptz,
  approved_by uuid REFERENCES public.marketplace_admin_accounts(account_id) ON DELETE SET NULL,
  CHECK (official_website IS NULL OR (length(official_website) <= 2048 AND official_website ~ '^https://'))
);
INSERT INTO referral_providers (provider_key, display_name, status)
SELECT DISTINCT provider_key, provider_key, 'legacy_unverified'
FROM referral_programs
ON CONFLICT (provider_key) DO NOTHING;
ALTER TABLE referral_programs
  ADD COLUMN IF NOT EXISTS provider_id uuid REFERENCES referral_providers(provider_id) ON DELETE RESTRICT;
UPDATE referral_programs p
SET provider_id = rp.provider_id
FROM referral_providers rp
WHERE p.provider_id IS NULL AND rp.provider_key = p.provider_key;
CREATE INDEX IF NOT EXISTS referral_programs_provider_status_idx
  ON referral_programs (provider_id, program_status);
DO $provider_guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'referral_programs_provider_id_required'
      AND conrelid = 'public.referral_programs'::regclass
  ) THEN
    ALTER TABLE referral_programs
      ADD CONSTRAINT referral_programs_provider_id_required
      CHECK (provider_id IS NOT NULL) NOT VALID;
  END IF;
END
$provider_guard$;
ALTER TABLE referral_programs VALIDATE CONSTRAINT referral_programs_provider_id_required;

CREATE TABLE IF NOT EXISTS program_market_variants (
  variant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES referral_programs(program_id) ON DELETE RESTRICT,
  country_code char(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  locale text NOT NULL CHECK (length(trim(locale)) BETWEEN 2 AND 20),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  reward_schema jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(reward_schema) = 'object'),
  eligibility_summary text NOT NULL DEFAULT '' CHECK (length(eligibility_summary) <= 2000),
  terms_url text CHECK (terms_url IS NULL OR (length(terms_url) <= 2048 AND terms_url ~ '^https://')),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'active', 'paused', 'retired')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_at timestamptz,
  approved_by uuid REFERENCES public.marketplace_admin_accounts(account_id) ON DELETE SET NULL,
  UNIQUE (program_id, country_code, locale),
  UNIQUE (program_id, variant_id)
);
CREATE INDEX IF NOT EXISTS program_market_variants_discovery_idx
  ON program_market_variants (program_id, country_code, status);

ALTER TABLE referral_offers
  ADD COLUMN IF NOT EXISTS market_variant_id uuid;
DO $offer_variant_guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'referral_offers_program_variant_fk'
      AND conrelid = 'public.referral_offers'::regclass
  ) THEN
    ALTER TABLE referral_offers
      ADD CONSTRAINT referral_offers_program_variant_fk
      FOREIGN KEY (program_id, market_variant_id)
      REFERENCES program_market_variants(program_id, variant_id)
      ON DELETE RESTRICT;
  END IF;
END
$offer_variant_guard$;
CREATE INDEX IF NOT EXISTS referral_offers_market_variant_idx
  ON referral_offers (market_variant_id, offer_status);

CREATE TABLE IF NOT EXISTS provider_proposals (
  proposal_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitter_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  proposed_provider_name text NOT NULL CHECK (length(trim(proposed_provider_name)) BETWEEN 2 AND 160),
  provider_category text NOT NULL CHECK (length(trim(provider_category)) BETWEEN 2 AND 80),
  official_website text NOT NULL CHECK (length(official_website) <= 2048 AND official_website ~ '^https://'),
  country_codes jsonb NOT NULL CHECK (jsonb_typeof(country_codes) = 'array' AND jsonb_array_length(country_codes) BETWEEN 1 AND 30),
  company_description text NOT NULL CHECK (length(trim(company_description)) BETWEEN 20 AND 3000),
  referral_mechanics text NOT NULL CHECK (length(trim(referral_mechanics)) BETWEEN 20 AND 4000),
  reward_details jsonb NOT NULL CHECK (jsonb_typeof(reward_details) = 'array' AND jsonb_array_length(reward_details) BETWEEN 1 AND 20),
  eligibility_and_conditions text NOT NULL CHECK (length(trim(eligibility_and_conditions)) BETWEEN 10 AND 3000),
  terms_url text CHECK (terms_url IS NULL OR (length(terms_url) <= 2048 AND terms_url ~ '^https://')),
  evidence_urls jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_urls) = 'array' AND jsonb_array_length(evidence_urls) <= 10),
  submitter_note text NOT NULL DEFAULT '' CHECK (length(submitter_note) <= 2000),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('draft', 'pending_review', 'needs_changes', 'approved', 'rejected', 'withdrawn')),
  review_note text,
  reviewed_by uuid REFERENCES public.marketplace_admin_accounts(account_id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  resulting_provider_id uuid REFERENCES referral_providers(provider_id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((status = 'approved') = (resulting_provider_id IS NOT NULL)),
  CHECK ((status IN ('approved', 'rejected')) = (reviewed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS provider_proposals_submitter_idx
  ON provider_proposals (submitter_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS provider_proposals_review_queue_idx
  ON provider_proposals (status, created_at ASC);

CREATE TABLE IF NOT EXISTS provider_proposal_audit_log (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposal_id uuid NOT NULL REFERENCES provider_proposals(proposal_id) ON DELETE RESTRICT,
  actor_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('submitted', 'edited', 'needs_changes', 'approved', 'rejected', 'withdrawn', 'merged')),
  before_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  after_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS provider_proposal_audit_recent_idx
  ON provider_proposal_audit_log (proposal_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON TABLE public.referral_providers TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.program_market_variants TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.provider_proposals TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT ON TABLE public.provider_proposal_audit_log TO referral_exchange_marketplace_runtime;
GRANT USAGE, SELECT ON SEQUENCE public.provider_proposal_audit_log_audit_id_seq TO referral_exchange_marketplace_runtime;
