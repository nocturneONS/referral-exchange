-- Public referral directory is intentionally separate from referral_offers/exchanges.
-- Public secrets are encrypted at rest; only approved active entries are revealed by the directory API.
CREATE TABLE IF NOT EXISTS public_referrals (
  referral_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  provider_id uuid NOT NULL REFERENCES referral_providers(provider_id) ON DELETE RESTRICT,
  market_variant_id uuid NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 140),
  category text NOT NULL DEFAULT 'Inne' CHECK (length(trim(category)) BETWEEN 2 AND 60),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  referral_url_ciphertext bytea,
  referral_code_ciphertext bytea,
  encryption_key_ref text NOT NULL CHECK (length(trim(encryption_key_ref)) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'published', 'paused', 'rejected')),
  views_count bigint NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  clicks_count bigint NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  moderation_note text,
  reviewed_by uuid REFERENCES marketplace_admin_accounts(account_id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT public_referrals_has_secret CHECK (
    referral_url_ciphertext IS NOT NULL OR referral_code_ciphertext IS NOT NULL
  ),
  CONSTRAINT public_referrals_variant_fk
    FOREIGN KEY (market_variant_id)
    REFERENCES program_market_variants(variant_id)
    ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS public_referrals_directory_idx
  ON public_referrals (status, provider_id, market_variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS public_referrals_owner_idx
  ON public_referrals (owner_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS public_referrals_search_idx
  ON public_referrals USING gin (to_tsvector('simple', title || ' ' || category || ' ' || description));
CREATE TABLE IF NOT EXISTS public_referral_reports (
  report_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL REFERENCES public_referrals(referral_id) ON DELETE CASCADE,
  reporter_account_id uuid REFERENCES accounts(account_id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (reason IN ('broken_link', 'expired', 'misleading', 'abuse', 'other')),
  details text NOT NULL DEFAULT '' CHECK (length(details) <= 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS public_referral_reports_queue_idx
  ON public_referral_reports (status, created_at ASC);
GRANT SELECT, INSERT, UPDATE ON public.public_referrals TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON public.public_referral_reports TO referral_exchange_marketplace_runtime;
