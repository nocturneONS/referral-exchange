-- Referral Exchange Trust Laboratory — initial PostgreSQL schema
-- Synthetic laboratory data only. Do not point this schema at production user data.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE simulation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  scenario_id text NOT NULL,
  scenario_version text NOT NULL,
  seed text NOT NULL,
  prng_algorithm text NOT NULL,
  simulation_started_at timestamptz NOT NULL,
  simulation_ended_at timestamptz,
  config jsonb NOT NULL,
  code_version text NOT NULL,
  trust_policy_version text,
  status text NOT NULL CHECK (status IN ('queued','running','completed','failed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE synthetic_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  synthetic_key text NOT NULL,
  created_at_sim timestamptz NOT NULL,
  account_age_days_at_run_start integer NOT NULL CHECK (account_age_days_at_run_start >= 0),
  activity_maturity_days integer NOT NULL DEFAULT 0 CHECK (activity_maturity_days >= 0),
  identity_assurance text NOT NULL DEFAULT 'none'
    CHECK (identity_assurance IN ('none','basic','verified','enhanced')),
  behavior_profile text NOT NULL,
  ground_truth_label text NOT NULL DEFAULT 'honest'
    CHECK (ground_truth_label IN ('honest','adversarial','mixed','unknown')),
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (run_id, synthetic_key),
  UNIQUE (run_id, id)
);

CREATE TABLE simulation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  sequence_no bigint NOT NULL,
  event_type text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  occurred_at_sim timestamptz NOT NULL,
  actor_account_id uuid,
  subject_account_id uuid,
  exchange_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, sequence_no),
  FOREIGN KEY (run_id, actor_account_id) REFERENCES synthetic_accounts(run_id, id),
  FOREIGN KEY (run_id, subject_account_id) REFERENCES synthetic_accounts(run_id, id)
);

CREATE TABLE exchanges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  initiator_account_id uuid NOT NULL,
  counterparty_account_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN (
    'proposed','counterparty_accepted','both_confirmed','in_progress',
    'completion_submitted','completed','disputed','resolved','cancelled','expired'
  )),
  terms_snapshot jsonb NOT NULL,
  proposed_at_sim timestamptz NOT NULL,
  started_at_sim timestamptz,
  completed_at_sim timestamptz,
  outcome text CHECK (outcome IN ('success','failure','partial','cancelled','unresolved')),
  trust_snapshot_initiator jsonb,
  trust_snapshot_counterparty jsonb,
  FOREIGN KEY (run_id, initiator_account_id) REFERENCES synthetic_accounts(run_id, id),
  FOREIGN KEY (run_id, counterparty_account_id) REFERENCES synthetic_accounts(run_id, id),
  CHECK (initiator_account_id <> counterparty_account_id)
);

CREATE TABLE trust_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  decision_type text NOT NULL CHECK (decision_type IN ('reputation','reliability','identity','network','risk')),
  engine_version text NOT NULL,
  policy_version text NOT NULL,
  calculated_at_sim timestamptz NOT NULL,
  value numeric(14,6),
  reason_codes text[] NOT NULL DEFAULT '{}',
  input_event_ids uuid[] NOT NULL DEFAULT '{}',
  explanation jsonb NOT NULL DEFAULT '{}'::jsonb,
  FOREIGN KEY (run_id, account_id) REFERENCES synthetic_accounts(run_id, id)
);

CREATE TABLE relationship_edges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  source_account_id uuid NOT NULL,
  target_account_id uuid NOT NULL,
  relationship_type text NOT NULL,
  weight numeric(12,6),
  first_seen_at_sim timestamptz NOT NULL,
  last_seen_at_sim timestamptz NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  FOREIGN KEY (run_id, source_account_id) REFERENCES synthetic_accounts(run_id, id),
  FOREIGN KEY (run_id, target_account_id) REFERENCES synthetic_accounts(run_id, id),
  CHECK (source_account_id <> target_account_id)
);

CREATE TABLE simulation_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  artifact_type text NOT NULL,
  format text NOT NULL,
  storage_key text NOT NULL,
  sha256 text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_accounts_run_profile ON synthetic_accounts(run_id, behavior_profile);
CREATE INDEX idx_events_run_sequence ON simulation_events(run_id, sequence_no);
CREATE INDEX idx_events_run_type_time ON simulation_events(run_id, event_type, occurred_at_sim);
CREATE INDEX idx_exchanges_run_status ON exchanges(run_id, status);
CREATE INDEX idx_decisions_run_account_time ON trust_decisions(run_id, account_id, calculated_at_sim);
CREATE INDEX idx_edges_run_source ON relationship_edges(run_id, source_account_id);
CREATE INDEX idx_edges_run_target ON relationship_edges(run_id, target_account_id);

-- Append-only event semantics are enforced by application permissions and
-- repository-level tests in the first implementation milestone. Production
-- deployments must additionally enforce immutable event storage at DB level.
