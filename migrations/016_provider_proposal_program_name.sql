-- Store the public name of the referral program separately from the provider brand.
ALTER TABLE public.provider_proposals
  ADD COLUMN IF NOT EXISTS proposed_program_name text NOT NULL DEFAULT 'Program poleceń'
  CHECK (length(trim(proposed_program_name)) BETWEEN 2 AND 160);
