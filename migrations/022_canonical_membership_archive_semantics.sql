-- Canonical provider membership must not leak archived entries through legacy mirrors.
-- Legacy records without a canonical mapping remain visible to the membership filter.
-- Once a legacy row is mapped, the canonical entry is the single source of truth.

BEGIN;

CREATE OR REPLACE VIEW public.account_referral_provider_memberships
WITH (security_invoker = true)
AS
  SELECT entry.owner_account_id AS account_id, entry.provider_id
  FROM public.referral_entries entry
  WHERE entry.archived_at IS NULL
  UNION
  SELECT offer.owner_account_id AS account_id, program.provider_id
  FROM public.referral_offers offer
  JOIN public.referral_programs program ON program.program_id = offer.program_id
  WHERE offer.referral_entry_id IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.referral_entry_sources source
      WHERE source.source_type = 'referral_offers'
        AND source.source_record_id = offer.offer_id
    )
  UNION
  SELECT legacy.owner_account_id AS account_id, legacy.provider_id
  FROM public.public_referrals legacy
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.referral_entry_sources source
    WHERE source.source_type = 'public_referrals'
      AND source.source_record_id = legacy.referral_id
  );

COMMENT ON VIEW public.account_referral_provider_memberships IS
  'Provider membership derived from non-archived canonical My Referrals entries; unmapped legacy rows remain included during compatibility transition.';

COMMIT;
