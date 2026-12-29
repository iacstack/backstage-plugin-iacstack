# ADR 0007 — Defer dynamic cross-stack output bindings

- Status: Deferred
- Date (UTC): 2026-12-24 (retrospective record; original decision date not asserted)
- Product: IaC Stack for Backstage
- Baseline and sources: [roadmap](../../ROADMAP.md), [v0.2 catalog guide](https://github.com/iacstack/backstage-plugin-iacstack/blob/887132f793231e3b9b22e6201f14a9a1645b5a83/docs/catalog.md).
- Related design: [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md); [roadmap](../../ROADMAP.md).
- Decision basis: Maintainer-approved design scope; this record does not approve release promotion.

## Context and problem

A composed Golden Path can use static common values and dependency ordering, but some downstream modules need values that only exist after an upstream apply.

## Options considered

Resolve outputs in the portal or render arbitrary expressions; require callers to supply static values; defer explicit runtime output bindings to a subsequent design.

## Decision

Reserve dynamic runtime cross-stack output bindings for v0.3.0. v0.2 supports only inputs resolved before rendering and declared `dependsOn` order. Do not add dynamic expressions, guessing output values, accessing secrets, or copying runtime outputs into Git. A future design must establish supported producer/consumer contracts and authorization before implementation.

## Consequences and guarantees

Preserve current controller and GitOps boundaries and avoid ambiguous secret handling. Deferred status means no promise of delivery or support. Keep versioned definitions immutable.

## Validation

Future design must define deterministic binding, authorization, stale/missing value handling, provenance, compatibility and secret-safe consumption. No implementation claimed.

## Related decisions

[ADR 0005](0005-versioned-offerings.md).

Only the version reservation is superseded by [ADR 0011](0011-native-offerings-and-runtime-matrix.md). Deferral remains in force.

- [ADR 0012 · Native public outputs in Golden Paths](0012-public-output-composition.md) · Proposed for Controller 0.8.5.

[ADR 0017](0017-native-composition-compatibility.md) supersedes only the deferral of verified typed native public references. All other binding restrictions remain.
