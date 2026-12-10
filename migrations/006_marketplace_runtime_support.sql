-- Upgrade existing marketplace databases with a non-sensitive flag used to
-- decide whether an offer can be published. Runtime roles do not need to read
-- encrypted referral URL/code ciphertext to evaluate this condition.
ALTER TABLE referral_offers
  ADD COLUMN IF NOT EXISTS has_referral_secret boolean
  GENERATED ALWAYS AS (
    referral_url_ciphertext IS NOT NULL OR referral_code_ciphertext IS NOT NULL
  ) STORED;
