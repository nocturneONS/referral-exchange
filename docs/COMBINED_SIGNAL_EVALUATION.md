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

## Rich honest-user counterexamples

Three additional matched controls extend beyond the deliberately broad-vs-concentrated comparisons:

- `honest_small_community_repeat_pair`: both labelled sides repeatedly exchange with one counterparty and alternate initiation, representing a small recurring community.
- `honest_seasonal_return_reciprocal`: both sides have an older account, a long quiet gap, then reciprocal repeated-pair activity.
- `honest_launch_promotion_broad`: both sides have a fresh account and a short burst distributed across four counterparties, representing an ordinary launch or promotion cohort.

Each comparison holds age, exchange timestamps, exchange count, account creation cohort size, partner topology and initiation direction constant. These are intentional exact-match counterexamples: the labels differ, but the observable feature vectors do not. This makes the limitation explicit rather than implying that a more elaborate combination of the same features establishes intent.

## Interpretation

When timing matches but partner structure differs, concentration and reciprocity add descriptive information in these synthetic comparisons. That does not establish fraud: legitimate small communities, repeated partnerships and reciprocal exchanges can produce the same patterns.

The exact repeat-pair and richer honest controls are essential. If honest and attack-labelled users have the same age, timestamps, partner allocation and directionality, the available features cannot distinguish intent.

## Safeguards

- Evaluation labels are joined only after feature extraction.
- No IP, device, shared-network or private-relationship inference.
- No classifier, risk score, threshold, KYC escalation, reputation penalty, influence cap, moderation or ban.
- No production policy is selected.
- Real-world calibration requires representative, independently labelled honest and abusive cases; synthetic results are not prevalence estimates.
