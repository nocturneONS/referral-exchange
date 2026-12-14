-- My Referrals: shared provider-membership projection for catalog and exchange filtering.
-- This migration is additive. It does not move or delete existing referral records.
-- Membership includes every owner entry regardless of publication/moderation state.

BEGIN;

CREATE INDEX IF NOT EXISTS referral_offers_owner_program_idx
  ON public.referral_offers (owner_account_id, program_id);

CREATE INDEX IF NOT EXISTS public_referrals_owner_provider_idx
  ON public.public_referrals (owner_account_id, provider_id);

CREATE OR REPLACE VIEW public.account_referral_provider_memberships
WITH (security_invoker = true)
AS
  SELECT o.owner_account_id AS account_id, p.provider_id
  FROM public.referral_offers o
  JOIN public.referral_programs p ON p.program_id = o.program_id
  UNION
  SELECT r.owner_account_id AS account_id, r.provider_id
  FROM public.public_referrals r;

COMMENT ON VIEW public.account_referral_provider_memberships IS
  'Provider-level My Referrals membership across current referral storage models. Includes all states; used only for server-side discovery exclusion.';

GRANT SELECT ON TABLE public.referral_programs TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.referral_offers TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.public_referrals TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.account_referral_provider_memberships TO referral_exchange_marketplace_runtime;

COMMIT;
