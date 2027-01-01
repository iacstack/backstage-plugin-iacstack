# ADR 0032 — Observe Controller 0.9.1 during Backstage 0.5.0 qualification

Accepted · 2027-01-01 · G1 · Backstage 0.5.0

## Decision

Adopt the [operational contract](https://github.com/iacstack/iac-stack-controller/blob/e3cbceca50215bbf98cae864b545e41b080d6eb9/docs/operational-status-v0.9.1.md) in 0.5.0, not a separate 0.5.1. Keep [ordinary attributed observations](0031-observe-ordinary-stack-090.md) separate from experimental Composition reads. Match the exact opt-in installation before reading. Neither a version string nor summary v1 selects a command profile. No new grant, target, endpoint or action. Never forward a raw object, output, plan, token or unbounded reason.

## Consumers and acceptance

* Backend: validate the authorized object, UID, generation, current True condition and attempt before projecting bounded dimensions. Downgrade unverifiable data. Keep raw checks for attribution, gates, claims and delivery. Keep the Git receipt independent and historical if current observation fails.
* My Requests and refresh: render the status, approval decision, drift, responsible party, next step and object age. Detail separates delivery, technical authorization, effect, closure, retry, policy and output availability. A delivered rejection is rejected, not approved. A claim is not success.
* Operations and Change Review: use the same vocabulary only where the existing scope permits. Never enable these views for an observation-only identity. Summary is not a review credential.
* Composition: project permitted child evidence separately. Carry DriftDetected on the affected child and parent, not its sibling. Do not expose denied children through aggregate counts. Preserve a higher-priority parent blocker.
* Verify focused sanitized contract cases and localized rendering. Missing, stale, unknown, unavailable, baseline and not applicable remain distinct. No broad retest. Controller-only Kind evidence is not Backstage qualification. Rollback disables the opt-in reader without changing receipts, existing selectors or stored data.
