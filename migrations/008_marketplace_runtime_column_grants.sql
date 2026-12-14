-- Tighten Marketplace runtime UPDATE permissions to the exact columns used by
-- PostgresMarketplaceService. The runtime must never be able to rewrite referral
-- ciphertext/key metadata or exchange participant/identity fields.
--
-- PostgreSQL triggers may still populate NEW.updated_at and lifecycle timestamps
-- when the application updates the single permitted status column.

REVOKE UPDATE ON TABLE
  public.referral_offers,
  public.exchanges,
  public.marketplace_command_idempotency
  FROM referral_exchange_marketplace_runtime;

GRANT UPDATE (
  title,
  description,
  reward_summary,
  offer_status,
  updated_at,
  published_at,
  closed_at
) ON TABLE public.referral_offers
  TO referral_exchange_marketplace_runtime;

GRANT UPDATE (exchange_status) ON TABLE public.exchanges
  TO referral_exchange_marketplace_runtime;

GRANT UPDATE (result_entity_id) ON TABLE public.marketplace_command_idempotency
  TO referral_exchange_marketplace_runtime;
