# Reputation Model

## Principles

Reputation is earned, slow-moving, non-transferable, and explainable. It is not a prediction of current safety and does not replace a dynamic risk assessment.

## Candidate inputs

- confirmed exchange outcomes;
- dispute and reversal history;
- reliability of counterparties at exchange start;
- account and activity maturity;
- counterparty diversity and relationship concentration;
- repeated-pair diminishing returns;
- transaction velocity and timing;
- evidence quality and confirmation independence.

## Exchange-start snapshot

When an exchange begins, persist immutable snapshots of both participants' relevant trust state. The eventual reputation contribution must use those snapshots, preventing a participant from increasing their score mid-exchange and retroactively amplifying the exchange.

## Diminishing influence

Apply separate diminishing-return controls for:
1. repeated exchanges with the same counterparty;
2. excessive total exchange volume in short windows;
3. concentrated influence from one trusted participant or tightly connected group.

The exact curves and caps are experimental parameters, not fixed production constants. A legitimate user with many independent counterparties should not be treated the same as a small coordinated cluster.

## Newcomer protection and cold start

Newcomer-to-newcomer exchanges should initially have zero or negligible reputation impact. Early activity should build behavioral evidence and account maturity without allowing easy reputation farming. The cold-start phase must be tested separately from a simulation seeded with founding members.

## No instant reputation cascade

A user's reputation must not immediately flow onward at full strength to their counterparties. Use direct evidence and bounded influence rather than transitive propagation.

## Negative outcomes

Disputes, reversals, and confirmed abuse should affect reliability/risk according to evidence quality and due process. Unresolved allegations should not be treated as confirmed fraud. Future production policy needs appeal and correction mechanisms.
