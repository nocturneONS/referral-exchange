# Trust Engine Specification

## Status

Design specification only. No production scoring formula or threshold is approved by this document.

## Purpose

Estimate the reliability of referral-exchange participants while making coordinated manipulation expensive, detectable, and explainable. The system must protect honest newcomers from being permanently disadvantaged and must not confuse correlation with proof of abuse.

## Separate outputs

### Reputation

A slow-moving summary of demonstrated historical reliability. It:
- grows gradually;
- is earned through completed, mutually confirmed exchanges;
- uses a snapshot of both participants' trust state when an exchange begins;
- has diminishing returns for repeated counterparties and excessive short-window activity;
- cannot be transferred or instantly propagated through a chain of users;
- is versioned and auditable.

### Risk

A dynamic assessment of current suspicious behavior. It may rise or fall as evidence changes and may trigger friction, review, or temporary limits independently of reputation. High reputation never grants immunity from risk controls.

### Reliability

A participant-level estimate based on outcomes, disputes, reversals, evidence quality, and the maturity/consistency of their history. Keep it conceptually distinct from raw reputation points.

### Identity confidence

A set of identity assurance signals (for example, optional verification tiers). Identity assurance is not a guarantee of honesty and must not be treated as such.

### Network assessment

A view of relationship patterns, concentration, repeated counterparties, and potential coordinated behavior. Network findings should normally contribute to risk or review, not directly erase earned reputation.

## Core modules (planned)

- Reputation Engine
- Reliability Engine
- Identity Engine
- Network Engine
- Sybil / Collusion Detection
- Risk Engine
- Decision Explainer and Audit Log

## Non-negotiable invariants

1. Newcomer-to-newcomer exchanges initially have zero or negligible reputation impact.
2. Reputation impact is based on immutable start-of-exchange snapshots, not the participants' later scores.
3. A trusted participant cannot mint unlimited reputation for newcomers.
4. Repeated exchanges with the same counterparty have diminishing marginal influence.
5. High transaction velocity can reduce influence or require review; it is not an automatic ban.
6. Account age alone grants no reputation.
7. Old inactive accounts and mature active accounts are distinct states.
8. KYC/identity verification is an assurance signal, not proof of honest conduct.
9. Reputation must not cascade through referral chains at full strength.
10. Risk flags must be explainable, time-bounded where appropriate, and appealable in a future product.
11. Shared IPs, devices, households, or geography are weak contextual signals, not standalone proof.
12. The system must measure false positives and disparate impact alongside attack resistance.

## Decision record

Each calculation should eventually persist:
- subject and relevant exchange IDs;
- input event IDs and time window;
- participant snapshots at exchange start;
- engine and policy versions;
- component scores and capped contributions;
- reason codes and human-readable explanation;
- decision timestamp and any review outcome.

## Calibration

No thresholds should be selected from intuition alone. Calibrate using:
- honest-user simulations with varied activity patterns;
- adversarial simulations and automated attack search;
- sensitivity analysis;
- false-positive and false-negative review;
- cold-start experiments over 7/30/90/180/365 simulated days.
