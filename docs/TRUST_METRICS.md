# Trust Metrics

Metrics must measure both abuse resistance and the cost imposed on honest users.

## Security metrics

- Sybil resistance: reputation inflation achieved per controlled identity/account.
- Time to target trust tier under each attack.
- Trusted-influence concentration: share of newcomer reputation attributable to top counterparties.
- Reputation leakage: amount of influence propagated through indirect paths.
- Detection latency: time from first malicious event to actionable signal.
- Attack cost: accounts, verified identities, exchanges, and simulated time required.

## Fairness and usability metrics

- False-positive rate on honest users and honest overlapping communities.
- False-negative rate on labeled attack scenarios.
- Time for an honest newcomer to reach useful participation levels.
- Organic growth and retention under different activity patterns.
- Friction rate: proportion of honest users sent to review or throttled.
- Recovery time after inactivity or a resolved dispute.

## Robustness metrics

- Sensitivity to parameter changes and random seeds.
- Stability across population sizes and network topologies.
- Calibration quality where probabilistic outputs are used.
- Reproducibility of run outputs.
- Decision explainability coverage.

## Reporting

Always report the scenario, seed, population, engine/policy version, denominator, and uncertainty. Never present one aggregate security score without its fairness and usability counterparts.
