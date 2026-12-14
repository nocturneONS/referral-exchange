-- Complete the marketplace offer lifecycle event permissions.
-- pauseOffer() and closeOffer() emit these events transactionally; without the
-- registry rows and platform-source permissions, the state update is rolled
-- back and the API can only return its generic command failure response.

BEGIN;

INSERT INTO event_type_registry (event_type, event_version, evidence_domain, correction_allowed)
VALUES
  ('referral_offer.paused', 1, 'referral_integrity', true),
  ('referral_offer.closed', 1, 'referral_integrity', true)
ON CONFLICT (event_type, event_version) DO NOTHING;

INSERT INTO evidence_source_event_permissions (source_id, event_type, event_version)
SELECT source_id, lifecycle.event_type, 1
FROM evidence_source_registry
CROSS JOIN (VALUES ('referral_offer.paused'), ('referral_offer.closed')) AS lifecycle(event_type)
WHERE source_type = 'platform' AND active = true
ON CONFLICT DO NOTHING;

COMMIT;
