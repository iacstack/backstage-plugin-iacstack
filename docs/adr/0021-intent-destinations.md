# ADR 0021 · Restrict initial intent creation to exclusive destinations

Accepted · 2026-12-29 · [0.4.0 implementation contract](../requests.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/942afbc49fb5b2e0dee71561ea6e1732fb1da74f/ROADMAP.md)

## Context

A lab with no delivery repository needs a single owner for declarative resources. Dual delivery can bypass independent review.

## Decision

Partially supersede ADR 0002 only for explicitly exclusive preapproved destinations and extend ADR 0003 only to permit initial IaCStack creation there. Git remains the default. No apply, updates, execution, decision or fallback. An installation subject to a stricter [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/3234ab12ce710f58af09a306e59cb2697152bfac/docs/design/rfc-004-backstage-integration.md) boundary must leave the mode off.

## Consequences and verification

Require separate inventory, admission and role verification. Test L01, L03–L05 and J08 before enabling. Creation may trigger an automatic workflow immediately.

Related decisions · [0001](0001-backstage-client-boundary.md) · [0002](0002-gitops-proposals.md) · [0003](0003-identity-operations.md) · [0006](0006-runtime-qualification.md) · [0014](0014-proposal-observations.md) · [0017](0017-native-composition-compatibility.md)

Partially superseded by [ADR 0027](0027-governed-intent-and-review.md). All other guarantees remain in effect.
