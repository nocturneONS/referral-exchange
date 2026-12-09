# Adversarial Parameter Search

## Scope

Schema `1.0.0`. This is a deterministic stress-test comparison, not a production reputation policy, risk score, classifier, false-positive estimate, or automated policy selector.

The sweep runs the same generated scenario inputs against five explicitly named exposure-policy profiles: baseline, strict, permissive, short-window and long-window. Default execution uses three seeds and six scenarios: organic control, trusted hub, distributed network, repeated pair, closed ring and KYC collusion.

## Metrics

- **Cap pressure:** capped directional contributions divided by candidate contributions. In organic control this is ordinary activity constrained by the hypothetical caps; it is not a false-positive rate.
- **Total exposure:** lifetime scenario-only exposure accumulated by all accounts.
- **Exposure per completed exchange:** a coarse efficiency comparison; compare alongside the attack-group exposure and the number of completed exchanges.
- **Evaluated group exposure/account:** in attack scenarios, coordinated accounts from the isolated oracle; in organic control, all accounts.
- **Rolling maxima:** maximum account and source exposure in the configured rolling window.

Oracle labels are used only to group synthetic results after the simulation. They are never features or policy inputs. No private relationship is inferred.

## Historical maturity

The source maturity proxy starts from each synthetic account's pre-existing `completedExchangeCount`, then increments after each successful simulated exchange. This makes founding/trusted-hub scenarios meaningful from the first simulated exchange. The simulator does not have historical pair-level records, so prior repeat counts for a specific pair are unknown and start at zero.

## Interpretation

No profile is automatically selected. A lower attack exposure is not automatically better if it substantially increases organic cap pressure. Review the full per-scenario table and compare across seeds before changing any production design.

KYC does not multiply influence. Shared counterparties, small networks and recurring partners are not evidence of family, friendship, common control or abuse. This experiment does not trigger KYC, moderation, reputation penalties or bans.
