-- Canonical My Referrals model (additive bridge migration).
-- Existing exchange offer IDs and their foreign keys remain untouched.
-- Legacy encrypted payloads are copied byte-for-byte; no plaintext is read or logged.

BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS referral_programs_program_provider_uidx
  ON public.referral_programs (program_id, provider_id);

CREATE TABLE IF NOT EXISTS public.referral_entries (
  referral_entry_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_account_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT,
  provider_id uuid NOT NULL REFERENCES public.referral_providers(provider_id) ON DELETE RESTRICT,
  program_id uuid NOT NULL,
  market_variant_id uuid,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 160),
  category text NOT NULL DEFAULT 'Inne' CHECK (length(trim(category)) BETWEEN 2 AND 80),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 4000),
  reward_summary text NOT NULL DEFAULT '' CHECK (length(reward_summary) <= 500),
  referral_url_ciphertext bytea,
  referral_code_ciphertext bytea,
  encryption_key_ref text,
  validation_status text NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('legacy_unverified','legacy_moderated','pending','verified','review_required','rejected')),
  validation_rule_version integer CHECK (validation_rule_version IS NULL OR validation_rule_version > 0),
  validated_at timestamptz,
  catalog_status text NOT NULL DEFAULT 'draft'
    CHECK (catalog_status IN ('not_published','draft','pending_review','published','paused','rejected')),
  legacy_source_type text CHECK (legacy_source_type IS NULL OR legacy_source_type IN ('referral_offers','public_referrals')),
  legacy_source_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT referral_entries_program_provider_fk
    FOREIGN KEY (program_id, provider_id)
    REFERENCES public.referral_programs(program_id, provider_id)
    ON DELETE RESTRICT,
  CONSTRAINT referral_entries_program_variant_fk
    FOREIGN KEY (program_id, market_variant_id)
    REFERENCES public.program_market_variants(program_id, variant_id)
    ON DELETE RESTRICT,
  CONSTRAINT referral_entries_encryption_key_check CHECK (
    (referral_url_ciphertext IS NULL AND referral_code_ciphertext IS NULL AND encryption_key_ref IS NULL)
    OR (encryption_key_ref IS NOT NULL AND length(trim(encryption_key_ref)) BETWEEN 1 AND 120)
  ),
  CONSTRAINT referral_entries_legacy_source_pair_check CHECK (
    (legacy_source_type IS NULL) = (legacy_source_id IS NULL)
  ),
  CONSTRAINT referral_entries_legacy_source_uidx UNIQUE (legacy_source_type, legacy_source_id)
);

CREATE INDEX IF NOT EXISTS referral_entries_owner_recent_idx
  ON public.referral_entries (owner_account_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS referral_entries_provider_discovery_idx
  ON public.referral_entries (provider_id, catalog_status, created_at DESC);
CREATE INDEX IF NOT EXISTS referral_entries_program_variant_idx
  ON public.referral_entries (program_id, market_variant_id);

CREATE TABLE IF NOT EXISTS public.referral_entry_sources (
  source_type text NOT NULL CHECK (source_type IN ('referral_offers','public_referrals')),
  source_record_id uuid NOT NULL,
  referral_entry_id uuid NOT NULL REFERENCES public.referral_entries(referral_entry_id) ON DELETE RESTRICT,
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (source_type, source_record_id)
);
CREATE INDEX IF NOT EXISTS referral_entry_sources_entry_idx
  ON public.referral_entry_sources (referral_entry_id);

CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  listing_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_entry_id uuid NOT NULL UNIQUE REFERENCES public.referral_entries(referral_entry_id) ON DELETE RESTRICT,
  legacy_offer_id uuid UNIQUE REFERENCES public.referral_offers(offer_id) ON DELETE RESTRICT,
  listing_status text NOT NULL DEFAULT 'draft'
    CHECK (listing_status IN ('draft','active','paused','closed')),
  matching_mode text NOT NULL DEFAULT 'open_to_proposals'
    CHECK (matching_mode IN ('open_to_proposals','wanted_providers')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_at timestamptz,
  closed_at timestamptz,
  CHECK ((listing_status IN ('active','paused','closed')) = (published_at IS NOT NULL)),
  CHECK ((listing_status = 'closed') = (closed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS marketplace_listings_discovery_idx
  ON public.marketplace_listings (listing_status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.marketplace_listing_wanted_providers (
  listing_id uuid NOT NULL REFERENCES public.marketplace_listings(listing_id) ON DELETE RESTRICT,
  provider_id uuid NOT NULL REFERENCES public.referral_providers(provider_id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (listing_id, provider_id)
);

CREATE TABLE IF NOT EXISTS public.provider_referral_link_rules (
  rule_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES public.referral_providers(provider_id) ON DELETE RESTRICT,
  program_id uuid NOT NULL,
  rule_version integer NOT NULL CHECK (rule_version > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  allowed_hosts text[] NOT NULL CHECK (cardinality(allowed_hosts) BETWEEN 1 AND 50),
  allowed_path_prefixes text[] NOT NULL DEFAULT ARRAY['/']::text[]
    CHECK (cardinality(allowed_path_prefixes) BETWEEN 1 AND 50),
  required_query_keys text[] NOT NULL DEFAULT ARRAY[]::text[]
    CHECK (cardinality(required_query_keys) <= 50),
  sample_url_template text CHECK (sample_url_template IS NULL OR length(sample_url_template) <= 2048),
  admin_notes text NOT NULL DEFAULT '' CHECK (length(admin_notes) <= 2000),
  approved_by uuid REFERENCES public.marketplace_admin_accounts(account_id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (program_id, provider_id)
    REFERENCES public.referral_programs(program_id, provider_id) ON DELETE RESTRICT,
  UNIQUE (program_id, rule_version),
  CHECK (status <> 'active' OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS provider_referral_link_rules_one_active_program_idx
  ON public.provider_referral_link_rules (program_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.referral_link_validation_events (
  validation_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_entry_id uuid NOT NULL REFERENCES public.referral_entries(referral_entry_id) ON DELETE RESTRICT,
  rule_id uuid REFERENCES public.provider_referral_link_rules(rule_id) ON DELETE RESTRICT,
  rule_version integer CHECK (rule_version IS NULL OR rule_version > 0),
  result text NOT NULL CHECK (result IN ('verified','review_required','rejected')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z0-9_]{1,80}$'),
  url_fingerprint bytea,
  safe_details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(safe_details) = 'object'),
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS referral_link_validation_events_entry_recent_idx
  ON public.referral_link_validation_events (referral_entry_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS public.referral_entry_backfill_issues (
  issue_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('referral_offers','public_referrals')),
  source_record_id uuid NOT NULL,
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z0-9_]{1,80}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (source_type, source_record_id, reason_code)
);

-- Preserve every legacy record as its own canonical row. No automatic deduplication:
-- encrypted payloads cannot safely be compared as plaintext by a schema migration.
INSERT INTO public.referral_entries (
  owner_account_id, provider_id, program_id, market_variant_id,
  title, category, description, reward_summary,
  referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref,
  validation_status, catalog_status, legacy_source_type, legacy_source_id,
  created_at, updated_at
)
SELECT
  o.owner_account_id, p.provider_id, o.program_id, o.market_variant_id,
  o.title, 'Inne', o.description, o.reward_summary,
  o.referral_url_ciphertext, o.referral_code_ciphertext, o.encryption_key_ref,
  'legacy_unverified', 'not_published', 'referral_offers', o.offer_id,
  o.created_at, o.updated_at
FROM public.referral_offers o
JOIN public.referral_programs p ON p.program_id = o.program_id
WHERE p.provider_id IS NOT NULL
  AND NOT EXISTS (
  SELECT 1 FROM public.referral_entries e
  WHERE e.legacy_source_type = 'referral_offers' AND e.legacy_source_id = o.offer_id
)
ON CONFLICT (legacy_source_type, legacy_source_id) DO NOTHING;

-- Public-directory rows carry their program through the selected market variant.
INSERT INTO public.referral_entries (
  owner_account_id, provider_id, program_id, market_variant_id,
  title, category, description, reward_summary,
  referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref,
  validation_status, catalog_status, legacy_source_type, legacy_source_id,
  created_at, updated_at
)
SELECT
  r.owner_account_id, r.provider_id, v.program_id, r.market_variant_id,
  r.title, r.category, r.description, '',
  r.referral_url_ciphertext, r.referral_code_ciphertext, r.encryption_key_ref,
  'legacy_moderated',
  CASE r.status
    WHEN 'published' THEN 'published'
    WHEN 'paused' THEN 'paused'
    WHEN 'rejected' THEN 'rejected'
    ELSE 'pending_review'
  END,
  'public_referrals', r.referral_id, r.created_at, r.updated_at
FROM public.public_referrals r
JOIN public.program_market_variants v ON v.variant_id = r.market_variant_id
JOIN public.referral_programs p ON p.program_id = v.program_id AND p.provider_id = r.provider_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.referral_entries e
  WHERE e.legacy_source_type = 'public_referrals' AND e.legacy_source_id = r.referral_id
)
ON CONFLICT (legacy_source_type, legacy_source_id) DO NOTHING;

-- Record any legacy directory row that cannot be mapped without guessing.
INSERT INTO public.referral_entry_backfill_issues (source_type, source_record_id, reason_code)
SELECT 'public_referrals', r.referral_id,
       CASE WHEN v.variant_id IS NULL THEN 'market_variant_missing'
            WHEN p.program_id IS NULL THEN 'provider_program_mismatch'
            ELSE 'unmapped_legacy_row' END
FROM public.public_referrals r
LEFT JOIN public.program_market_variants v ON v.variant_id = r.market_variant_id
LEFT JOIN public.referral_programs p ON p.program_id = v.program_id AND p.provider_id = r.provider_id
WHERE v.variant_id IS NULL OR p.program_id IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.referral_entry_backfill_issues (source_type, source_record_id, reason_code)
SELECT 'referral_offers', o.offer_id, 'program_provider_missing'
FROM public.referral_offers o
LEFT JOIN public.referral_programs p ON p.program_id = o.program_id
WHERE p.program_id IS NULL OR p.provider_id IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.referral_entry_sources (source_type, source_record_id, referral_entry_id)
SELECT e.legacy_source_type, e.legacy_source_id, e.referral_entry_id
FROM public.referral_entries e
WHERE e.legacy_source_type IS NOT NULL AND e.legacy_source_id IS NOT NULL
ON CONFLICT (source_type, source_record_id) DO NOTHING;

-- Keep the existing offer IDs intact for exchanges.offer_id foreign keys.
INSERT INTO public.marketplace_listings (
  referral_entry_id, legacy_offer_id, listing_status, matching_mode,
  created_at, updated_at, published_at, closed_at
)
SELECT
  s.referral_entry_id, o.offer_id,
  o.offer_status, 'open_to_proposals',
  o.created_at, o.updated_at, o.published_at, o.closed_at
FROM public.referral_entry_sources s
JOIN public.referral_offers o ON o.offer_id = s.source_record_id
WHERE s.source_type = 'referral_offers'
ON CONFLICT (legacy_offer_id) DO NOTHING;

-- Expand the shared provider-membership projection to include canonical entries.
CREATE OR REPLACE VIEW public.account_referral_provider_memberships
WITH (security_invoker = true)
AS
  SELECT e.owner_account_id AS account_id, e.provider_id
  FROM public.referral_entries e
  UNION
  SELECT o.owner_account_id AS account_id, p.provider_id
  FROM public.referral_offers o
  JOIN public.referral_programs p ON p.program_id = o.program_id
  UNION
  SELECT r.owner_account_id AS account_id, r.provider_id
  FROM public.public_referrals r;

COMMENT ON TABLE public.referral_entries IS
  'Canonical My Referrals entries. Legacy sources are preserved and mapped; encrypted referral material is never stored in plaintext.';
COMMENT ON TABLE public.marketplace_listings IS
  'Optional Exchange publication for a canonical referral entry. Legacy offer IDs remain linked for exchange history compatibility.';
COMMENT ON TABLE public.provider_referral_link_rules IS
  'Admin-approved, versioned URL allowlists. User-submitted URLs cannot create or modify validation rules.';
COMMENT ON TABLE public.referral_link_validation_events IS
  'Validation audit trail. Store reason codes and URL fingerprints only, never raw referral URLs or tokens.';

GRANT SELECT, INSERT, UPDATE ON TABLE public.referral_entries TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.referral_entry_sources TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.marketplace_listings TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.marketplace_listing_wanted_providers TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.provider_referral_link_rules TO referral_exchange_marketplace_runtime;
GRANT SELECT, INSERT ON TABLE public.referral_link_validation_events TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.referral_entry_backfill_issues TO referral_exchange_marketplace_runtime;
GRANT SELECT ON TABLE public.account_referral_provider_memberships TO referral_exchange_marketplace_runtime;

COMMIT;
