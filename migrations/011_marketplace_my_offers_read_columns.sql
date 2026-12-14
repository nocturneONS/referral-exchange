-- The authenticated seller dashboard reads updated_at and closed_at when
-- listing the current user's offers. Migration 009 intentionally narrowed
-- SELECT on referral_offers but omitted these two non-secret lifecycle fields.
-- Grant only the missing columns; encrypted referral material remains protected
-- by the existing column-level privilege set.
GRANT SELECT (updated_at, closed_at)
  ON TABLE public.referral_offers
  TO referral_exchange_marketplace_runtime;
