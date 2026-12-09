# Transaction Model

## Lifecycle

A reciprocal exchange is a two-party agreement with explicit states:

1. `proposed` — one party creates a proposal.
2. `counterparty_accepted` — the other party accepts the terms.
3. `initiator_confirmed` — first party confirms readiness/terms.
4. `双方_confirmed` — both parties have accepted the final exchange terms.
5. `in_progress` — agreed actions may be performed.
6. `completion_submitted` — one or both parties submit completion evidence.
7. `completed` — completion is confirmed under the chosen policy.
8. `disputed` — a party challenges completion or conduct.
9. `resolved` — a dispute has an outcome.
10. `cancelled` / `expired` — exchange ended without completion.

Implementation should use stable English enum values (for example, `both_confirmed` rather than the illustrative bilingual label above).

## Required records

- exchange ID and schema version;
- initiator and counterparty IDs;
- immutable terms snapshot;
- lifecycle timestamps;
- acceptance and confirmation events by each party;
- completion claims and evidence references;
- dispute and resolution events;
- trust snapshots captured at start;
- reputation/risk decisions and their engine versions.

## Confirmation policy

A proposal must not be treated as completed merely because one party says so. The simulation should test mutual confirmation, delayed responses, partial completion, conflicting evidence, disputes, cancellations, and fraudulent completion claims.

## Reputation timing

Do not award final reputation at proposal or acceptance. The eligible outcome and contribution timing are policy decisions to test. Record the start-of-exchange snapshots before either party can influence later scores.
