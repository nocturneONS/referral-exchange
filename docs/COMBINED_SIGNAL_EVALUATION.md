# Combined signal-family evaluation

## Question

Do multiple observable behavior families add information beyond account age, exchange volume and timing alone?

Every attack-labelled / honest-labelled pair has the same account age, exchange count, event timestamps, account-creation cohort size and completed status. In the first two comparisons only counterparty allocation and initiation direction vary.

## Signal families

1. **Temporal context:** account age, recent 48-hour/7-day volume, prior activity, personal-baseline rate ratio, return after inactivity and account-creation cohort size.
2. **Counterparty concentration:** distinct counterparties, top-counterparty share and HHI.
3. **Reciprocity:** directional partners and the share of partners with exchanges initiated in both directions.

Top-counterparty share and HHI are mathematically related; they must not be counted as independent evidence merely because they are separate fields.

## Matched comparisons

- `fresh_burst_concentrated_vs_broad`: same young-account age and four recent exchanges. Attack-labelled history repeats one partner and alternates initiation; honest launch-like history distributes the same dated exchanges across four partners.
- `dormant_return_concentrated_vs_broad`: same older-account age, one old exchange, three recent exchanges and identical inactivity gap. Only partner concentration and initiation direction vary.
- `repeat_pair_abuse_vs_honest`: both sides have identical repeated-partner, reciprocal histories. This deliberate control shows that repeated pairs cannot establish intent.

The report compares exact matching by family and for the complete selected feature vector, plus average absolute differences for selected concentration/direction fields. No threshold or classifier is fit.

## Interpretation

When timing matches but partner structure differs, concentration and reciprocity add descriptive information in these synthetic comparisons. That does not establish fraud: legitimate small communities, repeated partnerships and reciprocal exchanges can produce the same patterns.

The exact repeat-pair control is essential. If honest and attack-labelled users have the same age, timestamps, partner allocation and directionality, the available features cannot distinguish intent.

## Safeguards

- Evaluation labels are joined only after feature extraction.
- No IP, device, shared-network or private-relationship inference.
- No classifier, risk score, threshold, KYC escalation, reputation penalty, influence cap, moderation or ban.
- No production policy is selected.
- Real-world calibration requires representative, independently labelled honest and abusive cases; synthetic results are not prevalence estimates.
