-- Register all platform-owned marketplace offer lifecycle event types.
-- The created event was already emitted by the original marketplace service.
INSERT INTO event_type_registry (event_type, event_version, evidence_domain, correction_allowed)
VALUES
  ('referral_offer.created', 1, 'referral_integrity', true),
  ('referral_offer.updated', 1, 'referral_integrity', true)
ON CONFLICT (event_type, event_version) DO NOTHING;
