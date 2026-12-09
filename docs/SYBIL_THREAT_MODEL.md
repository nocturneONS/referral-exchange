# Sybil and Collusion Threat Model

## Assets to protect

- integrity of reputation and reliability estimates;
- fair access for legitimate newcomers;
- integrity of exchange completion records;
- user safety and privacy;
- auditability of trust decisions.

## Adversary goals

- create multiple accounts to simulate independent users;
- use trusted accounts as reputation hubs;
- form closed reciprocal rings;
- coordinate genuine people with verified identities;
- recycle reputation across multi-hop networks;
- generate fake completion evidence;
- exploit repeated exchanges or timing windows;
- age dormant accounts before activating them;
- take over established accounts;
- distribute activity slowly to evade velocity controls.

## Core attack families

- one operator controlling 5 or 20 accounts;
- one trusted hub boosting many newcomers;
- dense closed groups and reciprocal rings;
- KYC/identity-assured collusion;
- repeated pair farming;
- reputation recycling and multi-hop laundering;
- distributed low-and-slow coordination;
- high-velocity bursts;
- account takeover;
- false completion and collusive dispute handling.

## Defensive principles

1. Use multiple independent signals; no single heuristic is decisive.
2. Cap influence from one account and correlated clusters.
3. Diminish repeated-pair contributions.
4. Evaluate velocity in multiple windows (for example 24h, 7d, 30d) and in context.
5. Separate risk flags from permanent reputation penalties.
6. Treat identity verification as one signal, not a guarantee.
7. Do not equate shared network/device context with common control.
8. Require stronger evidence for severe actions.
9. Preserve reason codes and evidence provenance.
10. Turn every discovered exploit into a regression test.

## Red-team evaluation

Measure attack cost, time to acquire reputation, maximum reputation inflation, fraction of attack accounts flagged, collateral impact on honest users, and time to detection. Explicitly test legitimate family, workplace, and community networks to quantify false positives.
