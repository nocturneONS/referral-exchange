# Identity Model

## Purpose

Represent account maturity and identity assurance without conflating either with honesty.

## Separate dimensions

- `account_age`: elapsed time since account creation.
- `activity_maturity`: consistency and duration of meaningful platform activity.
- `identity_assurance`: optional verification state and evidence strength.
- `behavioral_history`: observed exchange outcomes and account actions.
- `network_context`: relationships and shared signals with other accounts.

An old account with no meaningful history is not automatically trusted. A recently created account with valid verification is still new and has not demonstrated exchange reliability.

## Identity assurance

Verification may increase confidence that an account corresponds to a distinct person or entity, depending on the method. It does not prove that the person will complete exchanges honestly. Multiple verified people may collude.

Do not store raw identity documents in the Trust Laboratory. Use synthetic verification states and opaque evidence references only.

## Privacy and fairness

Shared address, household, device, IP, or network may occur among legitimate users. Such signals must be minimized, access-controlled, retained only as long as justified, and never used as standalone proof of abuse. Production deployment requires a separate privacy/legal review and data-retention policy.
