# Long-term adversarial simulation

Schema `1.0.0`. The experiment spans 90, 180 and 365-day horizons and evaluates 30, 90, 180 and 365-day rolling exposure windows. Each attack is tested with three temporal schedules: uniform activity, activity clustered around 30/90/180/365-day rolling-window boundaries (evasion stress cases), and repeated burst/return episodes.

Attack topology comes from the existing isolated scenario generator. Exchange timestamps are deterministically redistributed across the chosen horizon. This isolates the temporal effect from topology; it does not claim to model every real-world attacker strategy.

Organic controls are generated separately for six synthetic archetypes: single partner, multi partner, returning, inactive aged, steady and sporadic. The archetype labels only select synthetic activity patterns and aggregate results; they are not inferred attributes, detector features or evidence of personal relationships. The single-partner profile repeats one counterparty; multi-partner rotates among several; returning uses separated activity episodes; inactive-aged concentrates a small number of exchanges near the end of the observation horizon.

## Limits

The simulator seeds account maturity from pre-existing completed exchange counts but has no historical pair-level graph. Historical pair repetition therefore starts unknown and is counted only within generated exchanges. The temporal schedule is a stress-test abstraction: it does not simulate organic partner discovery, user churn, account creation dates, or exchange negotiations.

Cap pressure is a descriptive measure, not a false-positive rate. No profile is selected automatically and no enforcement, KYC escalation, reputation penalty or ban is performed.
