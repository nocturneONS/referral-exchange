-- Approval locks an existing program row before checking for duplicate program keys.
-- PostgreSQL requires UPDATE privilege for SELECT ... FOR UPDATE.
-- Public offer listing also reads referral_offers, which was missing SELECT.
GRANT UPDATE ON TABLE public.referral_programs TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.referral_offers TO referral_exchange_marketplace_runtime;
