-- Canonical referral lifecycle and compatibility bridge.
-- Additive only: legacy offer IDs remain stable for exchange history.

BEGIN;

ALTER TABLE public.referral_entries
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE public.provider_referral_link_rules
  ADD COLUMN IF NOT EXISTS required_path_prefixes text[] NOT NULL DEFAULT ARRAY[]::text[];
ALTER TABLE public.provider_referral_link_rules
  ADD COLUMN IF NOT EXISTS allow_host_only boolean NOT NULL DEFAULT false;
ALTER TABLE public.provider_referral_link_rules
  ADD COLUMN IF NOT EXISTS allow_code_only boolean NOT NULL DEFAULT false;

ALTER TABLE public.referral_offers
  ADD COLUMN IF NOT EXISTS referral_entry_id uuid;

DO $entry_offer_fk$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'referral_offers_referral_entry_fk'
      AND conrelid = 'public.referral_offers'::regclass
  ) THEN
    ALTER TABLE public.referral_offers
      ADD CONSTRAINT referral_offers_referral_entry_fk
      FOREIGN KEY (referral_entry_id)
      REFERENCES public.referral_entries(referral_entry_id)
      ON DELETE RESTRICT;
  END IF;
END
$entry_offer_fk$;

CREATE UNIQUE INDEX IF NOT EXISTS referral_offers_referral_entry_uidx
  ON public.referral_offers (referral_entry_id)
  WHERE referral_entry_id IS NOT NULL;

-- Link old exchange offer IDs to the canonical rows created by migration 020.
UPDATE public.referral_offers o
SET referral_entry_id = s.referral_entry_id
FROM public.referral_entry_sources s
WHERE s.source_type = 'referral_offers'
  AND s.source_record_id = o.offer_id
  AND o.referral_entry_id IS NULL;

CREATE TABLE IF NOT EXISTS public.referral_entry_reports (
  report_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_entry_id uuid NOT NULL REFERENCES public.referral_entries(referral_entry_id) ON DELETE RESTRICT,
  reporter_account_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 120),
  details text NOT NULL DEFAULT '' CHECK (length(details) <= 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  reviewed_by uuid REFERENCES public.marketplace_admin_accounts(account_id) ON DELETE SET NULL,
  resolution_note text NOT NULL DEFAULT '' CHECK (length(resolution_note) <= 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS referral_entry_reports_status_recent_idx
  ON public.referral_entry_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS referral_entry_reports_entry_idx
  ON public.referral_entry_reports (referral_entry_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.referral_entry_activity (
  activity_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_entry_id uuid NOT NULL REFERENCES public.referral_entries(referral_entry_id) ON DELETE RESTRICT,
  actor_account_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('created','updated','validated','archived','listing_created','listing_updated','listing_closed')),
  changed_fields text[] NOT NULL DEFAULT ARRAY[]::text[],
  safe_details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(safe_details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS referral_entry_activity_entry_recent_idx
  ON public.referral_entry_activity (referral_entry_id, created_at DESC);

-- Archived entries stop contributing to My Referrals provider exclusions.
CREATE OR REPLACE VIEW public.account_referral_provider_memberships
WITH (security_invoker = true)
AS
  SELECT e.owner_account_id AS account_id, e.provider_id
  FROM public.referral_entries e
  WHERE e.archived_at IS NULL
  UNION
  SELECT o.owner_account_id AS account_id, p.provider_id
  FROM public.referral_offers o
  JOIN public.referral_programs p ON p.program_id = o.program_id
  UNION
  SELECT r.owner_account_id AS account_id, r.provider_id
  FROM public.public_referrals r;

COMMENT ON COLUMN public.referral_offers.referral_entry_id IS
  'Compatibility link to canonical My Referrals data. New listings must use the canonical entry as the source of truth.';
COMMENT ON COLUMN public.referral_entries.archived_at IS
  'Soft archive timestamp. Archived entries are excluded from My Referrals discovery and provider membership projections.';

GRANT SELECT, INSERT, UPDATE ON TABLE public.referral_entry_reports TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT ON TABLE public.referral_entry_activity TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.account_referral_provider_memberships TO referral_exchange_marketplace_runtime;

COMMIT;
