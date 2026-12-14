-- Make provider proposal submission idempotent and safe under concurrent per-account submissions.
ALTER TABLE public.provider_proposals
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_fingerprint bytea;

DO $proposal_idempotency_guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'provider_proposals_idempotency_key_length'
      AND conrelid = 'public.provider_proposals'::regclass
  ) THEN
    ALTER TABLE public.provider_proposals
      ADD CONSTRAINT provider_proposals_idempotency_key_length
      CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 8 AND 200);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'provider_proposals_request_fingerprint_length'
      AND conrelid = 'public.provider_proposals'::regclass
  ) THEN
    ALTER TABLE public.provider_proposals
      ADD CONSTRAINT provider_proposals_request_fingerprint_length
      CHECK (request_fingerprint IS NULL OR octet_length(request_fingerprint) = 32);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'provider_proposals_idempotency_pair'
      AND conrelid = 'public.provider_proposals'::regclass
  ) THEN
    ALTER TABLE public.provider_proposals
      ADD CONSTRAINT provider_proposals_idempotency_pair
      CHECK ((idempotency_key IS NULL) = (request_fingerprint IS NULL));
  END IF;
END
$proposal_idempotency_guard$;

CREATE UNIQUE INDEX IF NOT EXISTS provider_proposals_submitter_idempotency_uidx
  ON public.provider_proposals (submitter_account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
