# Shared-IP Abuse Signal

## Purpose
No one-account-per-IP rule is used. Shared IPs are common in households, offices, schools, hotels, mobile carrier NAT and VPNs; IP correlation is only a weak signal.

## Collection and privacy
- The Worker reads the edge-provided `CF-Connecting-IP` header.
- It computes HMAC-SHA-256 with the Worker secret `ABUSE_SIGNAL_HMAC_SECRET`.
- Only the keyed 32-byte fingerprint is stored. Raw IP addresses are never written to PostgreSQL or application logs.
- The secret is optional during rollout; without it, observations are skipped.
- Observations older than 30 days are deleted during subsequent observation writes.
- A keyed fingerprint is pseudonymous personal data, not anonymous data. The privacy notice must disclose this fraud-prevention processing and its retention.

## Default thresholds
Counts are distinct accounts created within the time window and observed using the same fingerprint:
- 3 accounts / 1h: review
- 5 accounts / 1h: step-up recommendation
- 5 accounts / 24h: review
- 8 accounts / 24h: step-up recommendation
- 8 accounts / 7d: review
- 12 accounts / 7d: step-up recommendation

Thresholds are held in `abuse_detection_config`. Runtime can read but cannot change them. Risk score is capped at 100: below 20 = low, 20–49 = review, 50+ = step-up.

## Enforcement boundary
This is telemetry only. It never blocks registration, login, offers or exchanges by itself. A step-up recommendation should trigger an additional verification/review policy, not an automatic ban.

## Limitations and next work
This first version observes authenticated API access, not the Neon Auth sign-up endpoint (which currently runs directly through Neon Managed Auth). Thus it is a co-access signal for accounts created in the given window, not a real-time registration throttle. Admin UI and controlled step-up actions remain separate follow-up work. Risk assessments must not be exposed to ordinary users.
