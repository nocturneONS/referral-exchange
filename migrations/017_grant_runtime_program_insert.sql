-- The catalog approval flow creates a referral_programs row after a provider proposal
-- has been reviewed. The runtime role previously had SELECT but not INSERT here,
-- causing every otherwise-valid approval to fail with a hidden PostgreSQL 42501.
GRANT INSERT ON TABLE public.referral_programs TO referral_exchange_marketplace_runtime;
