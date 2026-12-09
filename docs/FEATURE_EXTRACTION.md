# Feature Extraction Contract — Milestone 1.5

## Purpose and boundary

This module converts synthetic account records and observed exchange records into versioned, account-level descriptive features. It does not assign reputation, trust, fraud labels, sanctions, or risk decisions. It does not receive or inspect the scenario oracle, hidden controller mapping, cohort label, or behavior archetype.

Input: account records, exchange records, and a fixed ISO-8601 `asOf` timestamp.
Output: a deterministic `FeatureDataset` with schema version `1.0.0`, plus aggregate summaries for cross-scenario comparisons. Single-run CLI exports account-level features to a separate `.features.json` report.

## Feature groups

### Account maturity
- `accountAgeDays`: elapsed days since account creation.
- `activityMaturityDays`: elapsed days since recorded activity start; zero if no activity start is known.
- `activitySpanDays`: time between first and last observed exchange.
- `activeDaysIn30d`: distinct UTC calendar days with an exchange in the trailing 30 days.
- `daysSinceLastExchange`: null when there is no exchange history.

Account age and activity maturity are deliberately separate. Age alone is not evidence of trust.

### Volume and velocity
- Total exchange count and status counts.
- Exchange counts in rolling 24-hour, 7-day, and 30-day windows.
- `velocityAcceleration7dVs30d`: recent weekly pace divided by the average weekly pace over 30 days. Zero when the 30-day baseline is zero.

### Counterparty concentration
- `uniqueCounterpartyCount`: distinct observed counterparties. This is not a count of independently verified people.
- `topCounterpartyShare`: share of the account's exchanges involving its most frequent counterparty.
- `counterpartyHhi`: sum of squared counterparty exchange shares; larger values indicate more concentrated activity.

### Outcomes
- Completed, disputed, cancelled and pending counts.
- Completion and dispute shares use all observed exchanges as denominator. These are descriptive rates, not judgments about fault.

### Direction and reciprocity
- Each exchange may contain `initiatorId`. For newly generated synthetic exchanges, the initiator is selected deterministically from the two participants; legacy fixtures may omit this field.
- Reciprocity is the share of directional counterparties with at least one initiation in each direction.
- `reciprocalPartnerShare` is null when no directional exchange evidence exists.
- `directionalExchangeCoverage` in the dataset reports the share of exchanges with initiator data. Never interpret missing direction as lack of reciprocity.

### Network structure
- Unique degree, local clustering coefficient and connected component size are computed from the undirected observed exchange graph.
- These are structural descriptors only. Dense or shared networks can be legitimate communities.

## Explicitly unavailable / deferred signals

- **Independent identity count:** unique counterparties are not necessarily independent people; identity resolution is a separate future subsystem.
- **Trust influence exposure:** deferred until a versioned reputation/trust snapshot exists. Founding status is not a substitute for trust.
- **Shared IP/device/payment signals:** not present in the synthetic domain model; do not infer them from graph topology.
- **Initiator fairness:** current synthetic direction is generated, not evidence about real-world responsibility.

## Safety and evaluation rules

1. Feature extraction receives only observable accounts and exchanges, never the oracle.
2. Do not use `cohort` or `archetype` as input features; they are simulator controls/ground truth and would leak labels.
3. No single feature is proof of collusion or abuse.
4. Evaluate false positives on legitimate single-partner, family/community, high-activity and returning-user fixtures before any enforcement policy.
5. The same fixed `asOf` and input records must yield identical output.
7. Matrix summaries compare feature distributions across the seven synthetic scenarios; they are descriptive and are not detector thresholds.
6. Changes to feature semantics require a schema version change and regression tests.

## Running

```bash
npm test
npm run typecheck
npm run build
```
