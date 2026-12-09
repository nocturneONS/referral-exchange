# Repeated-wave farming results — 2026-12-09

## Run provenance

- Commit: `c533a5c36b29a74c7f9b4aed1399611ad50a172c`
- GitHub Actions run: [48315367516](https://github.com/nocturneONS/referral-exchange/actions/runs/48315367516)
- Seeds: 20261209, 20261210, 20261211
- Horizon: 90 days
- Experiment rows: 480 (3 seeds × 5 age cohorts × 4 group sizes × 4 intervals × 2 strategies)
- Verification: tests, typecheck, build, all simulation steps and artifact upload succeeded.
- Artifact includes the full JSON and Markdown report; see the linked Actions run.

## Mean results

Each row below averages 60 experiment rows (3 seeds × 5 age cohorts × 4 group sizes).

| Strategy | Interval | Waves | Unique accounts | Total exposure | Exposure/exchange | Cap pressure |
|---|---:|---:|---:|---:|---:|---:|
| Fresh cohorts | 7d | 13 | 276.25 | 468.988 | 0.562 | 33.3% |
| Fresh cohorts | 14d | 7 | 148.75 | 252.532 | 0.562 | 33.3% |
| Fresh cohorts | 30d | 3 | 63.75 | 108.228 | 0.562 | 33.3% |
| Fresh cohorts | 31d | 3 | 63.75 | 108.228 | 0.562 | 33.3% |
| Reused accounts | 7d | 13 | 21.25 | 127.500 | 0.154 | 72.8% |
| Reused accounts | 14d | 7 | 21.25 | 113.346 | 0.254 | 62.4% |
| Reused accounts | 30d | 3 | 21.25 | 78.576 | 0.410 | 60.1% |
| Reused accounts | 31d | 3 | 21.25 | 121.076 | 0.632 | 33.3% |

## Findings

1. **Identity churn defeats identity-local limits.** Fresh cohorts accumulate more total exposure because every wave introduces new identities. At a 7-day cadence, average total exposure is about 3.7× the reused-account strategy. This is not a detection result; it demonstrates that per-account and per-counterparty limits cannot, by themselves, aggregate activity across newly created accounts.
2. **Reusing the same accounts is constrained by history and repeated-pair diminishing returns.** With 7-day waves, exposure per exchange is 0.154 versus 0.562 for fresh cohorts. This comparison is descriptive and depends on the current synthetic ring pattern.
3. **The 30-to-31-day boundary matters.** For reused accounts, moving from 30 to 31 days raises mean exposure per exchange from 0.410 to 0.632 (about 54%). The 30-day cadence retains activity exactly on the inclusive rolling-window boundary; at 31 days, the earlier wave has aged out. This is a material timing-evasion weakness of a fixed rolling window, not a reason to ban or penalize returning users.
4. **Account age does not change exposure by itself.** Age cohorts vary independently of direct exchange history. Calendar age alone does not grant influence.
5. **Cap pressure is not a false-positive rate.** It measures contributions that the hypothetical exposure caps limited. It does not label users or establish abuse.

## What this does not establish

- No actual referral revenue, attacker cost, fraud loss, or profit is modeled.
- The synthetic wave pattern is intentionally repetitive and does not represent every real-world attack or ordinary user.
- The wave experiment does not yet include a matched organic user group performing the same repeated cadence. Do not infer that repeated activity by genuine users is abusive.
- No classifier, automatic KYC, reputation penalty, moderation action, ban, relationship inference, or production policy was implemented.

## Recommended next research step

Test the same 7/14/30/31-day recurring activity against honest returning users and legitimate seasonal referrers, then evaluate aggregate burst indicators that do not depend on private relationship inference or shared-network assumptions. Any candidate indicator must be descriptive first and must not trigger automatic enforcement.
