# Short-term reputation-farming simulation

## Why this experiment exists

The primary threat hypothesis is now short-term, low-margin abuse: a controller creates 5, 10, 20 or 50 accounts, then activates them in a concentrated campaign rather than spending months building each account. This is a research simulation, not an assertion that the marketplace has a known fraud rate or known fraud economics.

## Experiment dimensions

- Account age cohorts: 0–7, 8–30, 31–90, 91–180 and over 180 days.
- Campaign sizes: 5, 10, 20 and 50 controlled accounts.
- Activity windows: 1, 2, 7, 14 and 30 days.
- Evaluation horizons: 7, 30 and 90 days.
- Attack patterns: reciprocal ring, a prepared ring whose accounts have three prior direct completed exchanges, and an established active hub interacting with new controlled accounts.
- Honest controls: single-partner and multi-partner ordinary referral patterns.
- Multiple deterministic seeds.

The simulator records completed exchanges, capped/accepted influence exposure, exposure per account and per exchange, and account-days before activation. Account-days is an effort proxy, not a financial cost. Exposure is not money, profit, or a production reputation score.

## Critical separation: age vs history

Controlled accounts are assigned an age cohort but start with zero completed-exchange history. Thus, an account does not gain influence merely by remaining registered. The prepared-ring scenario gives each controlled account three prior direct completed exchanges before campaign activation; the account age is still varied independently. The established-hub scenario separately seeds one old active account with direct history to test a burst of new accounts around a trusted-looking source.

This is deliberately not a policy that treats all accounts older than 180 days as trustworthy. Account age can be a weak contextual prior; it cannot establish honesty, and it does not protect against account purchase, takeover, or prepared accounts.

## What this does not do

- No detector, classifier, automatic KYC request, reputation penalty, moderation decision or ban.
- No family/friend/household inference.
- No inference from shared network or counterparties alone.
- No monetary profit model; the user has not supplied real referral values, conversion rates, payout rules, or attacker costs.
- No production cap or age threshold is recommended by this experiment.

## Reading results

Compare attack exposure with organic controls, and compare the distribution across seeds, cohort ages, group sizes and activity windows. Organic cap pressure is a constrained contribution metric, not a false-positive rate or evidence of abuse. A policy should not be selected solely because it suppresses attack exposure; it must also preserve normal user activity.
