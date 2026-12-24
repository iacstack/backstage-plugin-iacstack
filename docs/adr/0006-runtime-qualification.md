# ADR 0006 — Version-specific runtime compatibility and release gates

- Status: Accepted
- Date (UTC): 2026-12-24 (retrospective record; original decision date not asserted)
- Product: IaC Stack for Backstage
- Baseline and sources: [v0.1.0 release record](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/release-0.1.0.md), [v0.2 candidate qualification](https://github.com/iacstack/backstage-plugin-iacstack/blob/887132f793231e3b9b22e6201f14a9a1645b5a83/docs/release-0.2.0.md).
- Related design: [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md); [roadmap](../../ROADMAP.md).
- Decision basis: Maintainer-approved design scope; this record does not approve release promotion.

## Context and problem

The controller owns the runtime contract. v0.1 targets controller v0.5.0, which lacks delegated retry. Supporting arbitrary versions complicates safety and produces misleading feature availability.

## Options considered

Maintain simultaneous v0.5/v0.6 runtime compatibility in v0.2; enable actions using only API discovery/version labels; qualify an explicit v0.6 runtime release and matching artifacts.

## Decision

Target controller v0.6.0 exclusively for plugin v0.2.0. Preserve v0.1 release history, but do not implement ongoing v0.5 compatibility or migration warnings as a v0.2 feature. Verify published controller SHA, image digest, ready Deployment, discovered CRDs and matching runner/CLI with explicit qualification. Unknown/mismatched runtime fails closed. Separate lab pins from production mappings. Publish tagged, verified packages independently after controlled upgrade, review and tests; never promote based on a candidate's tests alone.

## Consequences and guarantees

An explicit compatibility boundary reduces branching and preserves correctness of retry, drift and evidence. Definition migration is separate from runtime compatibility. v0.1 GitHub archives remain published; npm/marketplace distribution is not automatically authorized.

## Validation

Qualify exact published controller and matching runner/CLI and verify unsupported runtimes fail closed. The [v0.2 candidate qualification](https://github.com/iacstack/backstage-plugin-iacstack/blob/887132f793231e3b9b22e6201f14a9a1645b5a83/docs/release-0.2.0.md) and release documentation govern actual support and promotion.

## Related decisions

[ADR 0001](0001-backstage-client-boundary.md), [ADR 0003](0003-identity-operations.md), [ADR 0005](0005-versioned-offerings.md).
