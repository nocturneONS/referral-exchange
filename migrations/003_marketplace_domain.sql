-- Referral Exchange core marketplace domain (accounts, offers, exchanges, attribution).
-- Apply after 001_event_ledger.sql and 002_hmac_and_outbox_worker.sql.
-- No email, phone, legal name, IP address or raw referral secret is stored here.
-- Referral URLs/codes must be envelope-encrypted by the application before persistence.

INSERT INTO event_type_registry (event_type, event_version, evidence_domain, correction_allowed)
VALUES
  ('exchange.requested', 1, 'exchange_behavior', true),
  ('exchange.accepted', 1, 'exchange_behavior', true),
  ('exchange.started', 1, 'exchange_behavior', true),
  ('exchange.disputed', 1, 'exchange_integrity', true),
  ('exchange.cancelled', 1, 'exchange_integrity', true),
  ('referral.attribution_received', 1, 'referral_integrity', true),
  ('referral.attribution_verified', 1, 'referral_integrity', true),
  ('referral.attribution_rejected', 1, 'referral_integrity', true),
  ('account.closed', 1, 'account_lifecycle', true),
  ('referral_offer.published', 1, 'referral_integrity', true),
  ('referral_offer.paused', 1, 'referral_integrity', true),
  ('referral_offer.closed', 1, 'referral_integrity', true)
ON CONFLICT (event_type, event_version) DO NOTHING;

CREATE TABLE IF NOT EXISTS accounts (
  account_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_provider text NOT NULL CHECK (length(trim(auth_provider)) BETWEEN 1 AND 80),
  auth_subject_id text NOT NULL CHECK (length(trim(auth_subject_id)) BETWEEN 1 AND 255),
  handle_normalized text NOT NULL UNIQUE
    CHECK (handle_normalized = lower(handle_normalized)
      AND handle_normalized ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 80),
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'locked', 'closed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_at timestamptz,
  UNIQUE (auth_provider, auth_subject_id),
  CHECK ((account_status = 'closed') = (closed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS accounts_status_created_idx ON accounts (account_status, created_at DESC);

CREATE TABLE IF NOT EXISTS referral_programs (
  program_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL CHECK (length(trim(provider_key)) BETWEEN 1 AND 80),
  program_key text NOT NULL CHECK (length(trim(program_key)) BETWEEN 1 AND 120),
  program_name text NOT NULL CHECK (length(trim(program_name)) BETWEEN 1 AND 160),
  program_status text NOT NULL DEFAULT 'active' CHECK (program_status IN ('active', 'paused', 'retired')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (provider_key, program_key)
);

CREATE TABLE IF NOT EXISTS referral_offers (
  offer_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES referral_programs(program_id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 120),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 4000),
  reward_summary text NOT NULL DEFAULT '' CHECK (length(reward_summary) <= 500),
  referral_url_ciphertext bytea,
  referral_code_ciphertext bytea,
  encryption_key_ref text,
  has_referral_secret boolean GENERATED ALWAYS AS
    (referral_url_ciphertext IS NOT NULL OR referral_code_ciphertext IS NOT NULL) STORED,
  offer_status text NOT NULL DEFAULT 'draft' CHECK (offer_status IN ('draft', 'active', 'paused', 'closed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_at timestamptz,
  closed_at timestamptz,
  CHECK ((referral_url_ciphertext IS NULL AND referral_code_ciphertext IS NULL AND encryption_key_ref IS NULL)
      OR (encryption_key_ref IS NOT NULL AND length(trim(encryption_key_ref)) > 0)),
  CHECK ((offer_status IN ('active', 'paused', 'closed')) = (published_at IS NOT NULL)),
  CHECK ((offer_status = 'closed') = (closed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS referral_offers_discovery_idx
  ON referral_offers (program_id, created_at DESC) WHERE offer_status = 'active';
CREATE INDEX IF NOT EXISTS referral_offers_owner_idx
  ON referral_offers (owner_account_id, offer_status, updated_at DESC);

CREATE TABLE IF NOT EXISTS exchanges (
  exchange_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES referral_offers(offer_id) ON DELETE RESTRICT,
  owner_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  requester_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  exchange_status text NOT NULL DEFAULT 'requested'
    CHECK (exchange_status IN ('requested', 'accepted', 'in_progress', 'completed', 'disputed', 'cancelled', 'reversed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  accepted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  disputed_at timestamptz,
  cancelled_at timestamptz,
  reversed_at timestamptz,
  CHECK (owner_account_id <> requester_account_id),
  CHECK (accepted_at IS NULL OR accepted_at >= created_at),
  CHECK (started_at IS NULL OR (accepted_at IS NOT NULL AND started_at >= accepted_at)),
  CHECK (completed_at IS NULL OR (started_at IS NOT NULL AND completed_at >= started_at)),
  CHECK (disputed_at IS NULL OR disputed_at >= created_at),
  CHECK (cancelled_at IS NULL OR cancelled_at >= created_at),
  CHECK (reversed_at IS NULL OR (completed_at IS NOT NULL AND reversed_at >= completed_at))
);
CREATE INDEX IF NOT EXISTS exchanges_owner_recent_idx ON exchanges (owner_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS exchanges_requester_recent_idx ON exchanges (requester_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS exchanges_offer_status_idx ON exchanges (offer_id, exchange_status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS exchanges_one_open_request_per_offer_idx
  ON exchanges (offer_id, requester_account_id)
  WHERE exchange_status IN ('requested', 'accepted', 'in_progress', 'disputed');

CREATE OR REPLACE FUNCTION validate_exchange_write()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE offer_owner uuid; offer_state text; allowed_transition boolean;
BEGIN
  SELECT owner_account_id, offer_status INTO offer_owner, offer_state
  FROM referral_offers WHERE offer_id = NEW.offer_id;
  IF offer_owner IS NULL OR offer_owner <> NEW.owner_account_id THEN
    RAISE EXCEPTION 'exchange owner must match the selected offer owner';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.exchange_status <> 'requested' OR offer_state <> 'active' THEN
      RAISE EXCEPTION 'new exchanges require an active offer and requested status';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.offer_id <> OLD.offer_id OR NEW.owner_account_id <> OLD.owner_account_id
     OR NEW.requester_account_id <> OLD.requester_account_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'exchange participants, offer and creation time are immutable';
  END IF;

  IF NEW.exchange_status = OLD.exchange_status THEN
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
  END IF;

  allowed_transition :=
    (OLD.exchange_status = 'requested' AND NEW.exchange_status IN ('accepted', 'cancelled')) OR
    (OLD.exchange_status = 'accepted' AND NEW.exchange_status IN ('in_progress', 'cancelled')) OR
    (OLD.exchange_status = 'in_progress' AND NEW.exchange_status IN ('completed', 'disputed', 'cancelled')) OR
    (OLD.exchange_status = 'completed' AND NEW.exchange_status IN ('disputed', 'reversed')) OR
    (OLD.exchange_status = 'disputed' AND NEW.exchange_status IN ('completed', 'reversed', 'cancelled'));
  IF NOT allowed_transition THEN
    RAISE EXCEPTION 'invalid exchange status transition: % -> %', OLD.exchange_status, NEW.exchange_status;
  END IF;

  NEW.updated_at := clock_timestamp();
  IF NEW.exchange_status = 'accepted' THEN NEW.accepted_at := COALESCE(NEW.accepted_at, NEW.updated_at); END IF;
  IF NEW.exchange_status = 'in_progress' THEN NEW.started_at := COALESCE(NEW.started_at, NEW.updated_at); END IF;
  IF NEW.exchange_status = 'completed' THEN NEW.completed_at := COALESCE(NEW.completed_at, NEW.updated_at); END IF;
  IF NEW.exchange_status = 'disputed' THEN NEW.disputed_at := COALESCE(NEW.disputed_at, NEW.updated_at); END IF;
  IF NEW.exchange_status = 'cancelled' THEN NEW.cancelled_at := COALESCE(NEW.cancelled_at, NEW.updated_at); END IF;
  IF NEW.exchange_status = 'reversed' THEN NEW.reversed_at := COALESCE(NEW.reversed_at, NEW.updated_at); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS exchanges_validate_write ON exchanges;
CREATE TRIGGER exchanges_validate_write BEFORE INSERT OR UPDATE ON exchanges
FOR EACH ROW EXECUTE FUNCTION validate_exchange_write();

CREATE TABLE IF NOT EXISTS referral_attributions (
  attribution_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exchange_id uuid NOT NULL UNIQUE REFERENCES exchanges(exchange_id) ON DELETE RESTRICT,
  beneficiary_account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES referral_programs(program_id) ON DELETE RESTRICT,
  provider_key text NOT NULL CHECK (length(trim(provider_key)) BETWEEN 1 AND 80),
  provider_reference text NOT NULL CHECK (length(trim(provider_reference)) BETWEEN 1 AND 255),
  provider_source_id text NOT NULL REFERENCES evidence_source_registry(source_id) ON DELETE RESTRICT,
  evidence_event_id uuid NOT NULL REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  attribution_status text NOT NULL DEFAULT 'received'
    CHECK (attribution_status IN ('received', 'verified', 'rejected', 'reversed')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  verified_at timestamptz,
  rejected_at timestamptz,
  reversed_at timestamptz,
  UNIQUE (provider_key, provider_reference),
  CHECK ((attribution_status = 'verified') = (verified_at IS NOT NULL)),
  CHECK ((attribution_status = 'rejected') = (rejected_at IS NOT NULL)),
  CHECK ((attribution_status = 'reversed') = (reversed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS referral_attributions_beneficiary_idx
  ON referral_attributions (beneficiary_account_id, received_at DESC);

CREATE OR REPLACE FUNCTION validate_referral_attribution()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE exchange_requester uuid; exchange_program uuid; v_source_type text; event_subject text; event_domain text;
BEGIN
  SELECT e.requester_account_id, o.program_id INTO exchange_requester, exchange_program
  FROM exchanges e JOIN referral_offers o ON o.offer_id = e.offer_id
  WHERE e.exchange_id = NEW.exchange_id;
  SELECT es.source_type INTO v_source_type FROM evidence_source_registry es
  WHERE es.source_id = NEW.provider_source_id AND es.active = true;
  SELECT subject_id, evidence_domain INTO event_subject, event_domain
  FROM event_ledger WHERE event_id = NEW.evidence_event_id;
  IF exchange_requester IS NULL OR exchange_requester <> NEW.beneficiary_account_id
     OR exchange_program <> NEW.program_id THEN
    RAISE EXCEPTION 'attribution beneficiary and program must match the exchange';
  END IF;
  IF v_source_type IS DISTINCT FROM 'provider' THEN
    RAISE EXCEPTION 'referral attribution must originate from an active provider source';
  END IF;
  IF event_subject <> NEW.beneficiary_account_id::text OR event_domain <> 'referral_integrity' THEN
    RAISE EXCEPTION 'attribution evidence must be a referral-integrity event for the beneficiary';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS referral_attributions_validate ON referral_attributions;
CREATE TRIGGER referral_attributions_validate BEFORE INSERT OR UPDATE ON referral_attributions
FOR EACH ROW EXECUTE FUNCTION validate_referral_attribution();

CREATE TABLE IF NOT EXISTS exchange_event_links (
  exchange_id uuid NOT NULL REFERENCES exchanges(exchange_id) ON DELETE RESTRICT,
  event_id uuid NOT NULL REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES accounts(account_id) ON DELETE RESTRICT,
  participant_role text NOT NULL CHECK (participant_role IN ('owner', 'requester')),
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (exchange_id, event_id, account_id)
);
CREATE INDEX IF NOT EXISTS exchange_event_links_event_idx ON exchange_event_links (event_id);

CREATE OR REPLACE FUNCTION validate_exchange_event_link()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_subject text; owner_id uuid; requester_id uuid;
BEGIN
  SELECT subject_id INTO event_subject FROM event_ledger WHERE event_id = NEW.event_id;
  SELECT owner_account_id, requester_account_id INTO owner_id, requester_id
  FROM exchanges WHERE exchange_id = NEW.exchange_id;
  IF event_subject <> NEW.account_id::text
     OR (NEW.participant_role = 'owner' AND owner_id <> NEW.account_id)
     OR (NEW.participant_role = 'requester' AND requester_id <> NEW.account_id) THEN
    RAISE EXCEPTION 'exchange event link must match the event subject and exchange participant';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS exchange_event_links_validate ON exchange_event_links;
CREATE TRIGGER exchange_event_links_validate BEFORE INSERT OR UPDATE ON exchange_event_links
FOR EACH ROW EXECUTE FUNCTION validate_exchange_event_link();

-- Domain records are mutable projections; the event ledger remains the append-only audit
-- source. Application services must write the ledger event and projection update atomically.
-- Do not grant client roles direct UPDATE/DELETE access to these tables.
