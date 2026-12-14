-- Restrict Marketplace runtime reads on offers to fields used by the API.
-- Ciphertext remains readable by the trusted Worker service because it must decrypt
-- the referral for an eligible requester; it is never exposed by public offer queries.
REVOKE SELECT ON TABLE public.referral_offers
  FROM referral_exchange_marketplace_runtime;

GRANT SELECT (
  offer_id,
  owner_account_id,
  program_id,
  offer_status,
  title,
  description,
  reward_summary,
  created_at,
  published_at,
  has_referral_secret,
  referral_url_ciphertext,
  referral_code_ciphertext,
  encryption_key_ref
) ON TABLE public.referral_offers
  TO referral_exchange_marketplace_runtime;
