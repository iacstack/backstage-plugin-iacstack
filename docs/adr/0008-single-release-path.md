# ADR 0008 — One qualified GitHub Actions candidate and same-byte publication

- Status: Accepted (maintainer-approved process consolidation, 2026-12-24; no release approval)
- Scope: Backstage only. Product architecture and supported Controller v0.6.0 mapping are unchanged.
- Related: [ADR 0006](0006-runtime-qualification.md), [CI/CD](../ci-cd.md).

## Context

The v0.2.0 release was successfully published from reviewed source using a version-specific tag workflow. Branch validation, package rehearsal and tag validation each repeated offline checks/build and packing. The process should preserve release evidence without rebuilding after human approval or relying on a developer's personal GitHub token.

## Decision

One official path: ordinary PR validation and main push validation; the exact reviewed, unreleased main SHA stages two tested archives and their SHA256SUMS in an immutable Actions artifact. Restage only if necessary (expired/missing/failed candidate). Extended Kind qualification against that exact artifact uses extracted, verified distribution files instead of a second build. G2 requires the candidate SHA, run/attempt/artifact ID and digests, qualification run and human-reviewed evidence, including exclusions. The manual promotion workflow verifies the source run, artifact, checksums, qualification and exact main, creates or resumes a matching draft, downloads and compares every stored asset, publishes via scoped workflow token, and verifies public downloads. A mismatch fails closed; do not replace an existing tag or clobber mismatched assets. No npm/marketplace publication or product change.

## Consequences

Ordinary feature-branch push + PR duplicate triggers and the packaging dry-run are removed; actual pack contents are checked once in each validation. Runtime and independent real host/SCM evidence remain required for the support claimed; a mock is not a live provider result. Kind and targeted EKS are different runtime gates; EKS remains opt-in and not a default plugin release cost. Expired artifacts need a fresh acknowledged restage/qualification and G2. No additional release is authorized by this ADR.
