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

1. Use multiple independent behavioral signals; no single heuristic is decisive.
2. Cap influence from one account and correlated clusters only where evidence supports a real coordinated pattern.
3. Diminish repeated-pair contributions without treating a small number of partners as suspicious by itself.
4. Evaluate velocity in multiple windows (for example 24h, 7d, 30d) and in context.
5. Separate risk flags from permanent reputation penalties.
6. Treat identity verification as one signal, not a guarantee.
7. Shared counterparties, small components, reciprocal contacts, IPs, devices or geography are not proof of common control and must not trigger enforcement on their own.
8. Do not attempt to infer family, friendship, household, workplace or other private relationships. Users are not required to explain or prove such relationships.
9. Require stronger evidence for severe actions; KYC comes before human moderation where proportionate, and only a human can decide a ban.
10. Preserve reason codes and evidence provenance.
11. Turn every discovered exploit into a regression test.

## Red-team evaluation

Measure attack cost, time to acquire reputation, maximum reputation inflation, fraction of attack accounts escalated, and impact on ordinary behavior profiles. Include small-network and single-partner controls to ensure topology alone does not trigger KYC or moderation. Do not create a family/friend detector or claim to estimate relationship-based false-positive rates.
