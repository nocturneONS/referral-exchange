-- Least-privilege SQL access for the Marketplace HTTP runtime.
-- The application login role inherits this NOLOGIN group role.
-- No DELETE/TRUNCATE, no ledger mutation, and no direct writes to evidence registries.

GRANT USAGE ON SCHEMA public TO referral_exchange_marketplace_runtime;

GRANT SELECT, INSERT ON TABLE public.accounts
  TO referral_exchange_marketplace_runtime;

GRANT SELECT ON TABLE
  public.referral_programs,
  public.event_type_registry,
  public.evidence_source_registry,
  public.evidence_source_event_permissions
  TO referral_exchange_marketplace_runtime;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.referral_offers,
  public.exchanges,
  public.marketplace_command_idempotency
  TO referral_exchange_marketplace_runtime;

GRANT SELECT, INSERT ON TABLE
  public.event_ledger,
  public.event_lineage
  TO referral_exchange_marketplace_runtime;

GRANT INSERT ON TABLE
  public.event_outbox,
  public.referral_attributions
  TO referral_exchange_marketplace_runtime;

GRANT USAGE ON SEQUENCE public.event_outbox_outbox_id_seq
  TO referral_exchange_marketplace_runtime;
