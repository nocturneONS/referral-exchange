-- Two-party completion confirmation for marketplace exchanges.
ALTER TABLE public.exchanges
  ADD COLUMN IF NOT EXISTS owner_completion_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS requester_completion_confirmed_at timestamptz;

INSERT INTO public.event_type_registry (event_type, event_version, evidence_domain, correction_allowed)
VALUES
  ('exchange.completion_confirmed', 1, 'exchange_behavior', true)
ON CONFLICT (event_type, event_version) DO NOTHING;

INSERT INTO public.evidence_source_event_permissions (source_id, event_type, event_version)
SELECT source_id, 'exchange.completion_confirmed', 1
FROM public.evidence_source_registry
WHERE source_type = 'platform' AND active = true
ON CONFLICT DO NOTHING;

DO $body$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'referral_exchange_marketplace_runtime') THEN
    EXECUTE 'GRANT UPDATE (owner_completion_confirmed_at, requester_completion_confirmed_at) ON TABLE public.exchanges TO referral_exchange_marketplace_runtime';
  END IF;
END;
$body$;
