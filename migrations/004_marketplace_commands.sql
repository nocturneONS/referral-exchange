-- Marketplace command idempotency and provider attribution integrity.
INSERT INTO event_type_registry (event_type, event_version, evidence_domain, correction_allowed)
VALUES
  ('referral_offer.created', 1, 'referral_integrity', true),
  ('referral.attribution_reversed', 1, 'referral_integrity', true)
ON CONFLICT (event_type, event_version) DO NOTHING;

CREATE TABLE IF NOT EXISTS marketplace_command_idempotency (
  actor_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) BETWEEN 8 AND 200),
  command_type text NOT NULL CHECK (length(trim(command_type)) BETWEEN 1 AND 80),
  request_fingerprint bytea NOT NULL,
  result_entity_type text NOT NULL CHECK (result_entity_type IN ('offer', 'exchange')),
  result_entity_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (actor_account_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS marketplace_command_idempotency_created_idx
  ON marketplace_command_idempotency (created_at);

CREATE OR REPLACE FUNCTION validate_referral_attribution()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  exchange_requester uuid;
  exchange_program uuid;
  v_source_type text;
  event_subject text;
  event_domain text;
  event_source_id text;
  event_type_name text;
BEGIN
  SELECT e.requester_account_id, o.program_id INTO exchange_requester, exchange_program
  FROM exchanges e JOIN referral_offers o ON o.offer_id = e.offer_id
  WHERE e.exchange_id = NEW.exchange_id;

  SELECT es.source_type INTO v_source_type
  FROM evidence_source_registry es
  WHERE es.source_id = NEW.provider_source_id AND es.active = true;

  SELECT subject_id, evidence_domain, source_id, event_type
  INTO event_subject, event_domain, event_source_id, event_type_name
  FROM event_ledger WHERE event_id = NEW.evidence_event_id;

  IF exchange_requester IS NULL OR exchange_requester <> NEW.beneficiary_account_id
     OR exchange_program <> NEW.program_id THEN
    RAISE EXCEPTION 'attribution beneficiary and program must match the exchange';
  END IF;
  IF v_source_type IS DISTINCT FROM 'provider' THEN
    RAISE EXCEPTION 'referral attribution must originate from an active provider source';
  END IF;
  IF event_source_id IS DISTINCT FROM NEW.provider_source_id
     OR event_subject IS DISTINCT FROM NEW.beneficiary_account_id::text
     OR event_domain IS DISTINCT FROM 'referral_integrity' THEN
    RAISE EXCEPTION 'attribution evidence must match the provider source and beneficiary';
  END IF;
  IF (NEW.attribution_status = 'received' AND event_type_name <> 'referral.attribution_received')
     OR (NEW.attribution_status = 'verified' AND event_type_name <> 'referral.attribution_verified')
     OR (NEW.attribution_status = 'rejected' AND event_type_name <> 'referral.attribution_rejected')
     OR (NEW.attribution_status = 'reversed' AND event_type_name <> 'referral.attribution_reversed') THEN
    RAISE EXCEPTION 'attribution status must match the provider event type';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.exchange_id <> OLD.exchange_id
       OR NEW.beneficiary_account_id <> OLD.beneficiary_account_id
       OR NEW.program_id <> OLD.program_id
       OR NEW.provider_key <> OLD.provider_key
       OR NEW.provider_reference <> OLD.provider_reference
       OR NEW.provider_source_id <> OLD.provider_source_id
       OR NEW.received_at <> OLD.received_at THEN
      RAISE EXCEPTION 'attribution identity and provider evidence are immutable';
    END IF;
    IF NOT (
      (OLD.attribution_status = 'received' AND NEW.attribution_status IN ('verified', 'rejected')) OR
      (OLD.attribution_status = 'verified' AND NEW.attribution_status = 'reversed')
    ) THEN
      RAISE EXCEPTION 'invalid attribution status transition: % -> %', OLD.attribution_status, NEW.attribution_status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS referral_attributions_validate ON referral_attributions;
CREATE TRIGGER referral_attributions_validate BEFORE INSERT OR UPDATE ON referral_attributions
FOR EACH ROW EXECUTE FUNCTION validate_referral_attribution();

-- This command table is operational idempotency state, not reputation evidence.
-- Keep it for at least the maximum API retry window; cleanup requires a separate retention policy.
