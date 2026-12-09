# Repeated-wave reputation-farming simulation

## Objective

Test whether an attacker can repeatedly restart influence accumulation by introducing fresh cohorts, or regain influence by reusing the same accounts after rolling caps expire. The experiment covers a 90-day campaign and wave intervals of 7, 14, 30 and 31 days.

## Compared strategies

- **fresh_cohorts**: each wave introduces a new batch of 5, 10, 20 or 50 controlled accounts. Each batch completes three passes around its ring (three times the account count in exchanges), then the next wave uses entirely new identities.
- **reused_accounts**: the same accounts and counterparties repeat the same campaign at every wave. Their direct completed-exchange history and lifetime repeated-pair diminishing returns carry across waves.

Both strategies run across the account-age cohorts used by the short-term simulator and multiple deterministic seeds. The full timeline is fed to the existing 30-day rolling exposure model; windows are not manually reset between waves.

## Why 30 and 31 days both matter

The 30-day interval lands exactly on the configured rolling-window boundary. The 31-day interval tests activity just beyond it. This exposes boundary behavior rather than assuming that a calendar month and a rolling 30-day window are interchangeable.

## Metrics

The report records wave count, unique controlled accounts, completed exchanges, total exposure, exposure per account and exchange, cap pressure, maximum account-window exposure, and maximum single-source-window exposure. Exposure is a simulation metric, not money, profit, a reputation score, or an enforcement decision.

## Interpretation and limitations

- Fresh cohorts deliberately model account churn: per-account caps cannot by themselves aggregate activity across identities.
- Reused accounts test whether activity history and repeated-pair diminishing returns persist when rolling caps expire.
- Account age is varied separately from activity history. A dormant account does not receive prior exchange history merely because it is old.
- This is not a family/friend detector and does not infer private relationships.
- No automatic KYC, penalty, moderation, ban, classifier, monetary economics, or production policy is introduced.
- Results must be compared with organic-user impact before any policy is considered.
