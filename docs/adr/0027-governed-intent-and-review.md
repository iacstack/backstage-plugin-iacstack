# ADR 0027 — Exclusive parent creation and individual plan authority

**Status** Accepted · 2026-12-30 UTC · Design decision only

**Product** IaC Stack for Backstage · [v0.4.0 baseline](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/release-0.4.0.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/c1ca7c596baeba5c4a5edb633bd305a4d054ee3d/ROADMAP.md) · [Related RFC](../design/rfc-controller-adapters.md)

## Context

The existing exception allows initial IaCStack creation at exclusive destinations. A single Composition can cause several child reconciliations. A group-level approval or retry of a whole order could bypass the independent plan or replay a successful delivery.

## Options considered

Git-only delivery preserves protected review but excludes approved direct installations. General Kubernetes edit permissions or a parent-wide approval would broaden authority without an equivalent bound operation. Narrow parent creation and individual decisions preserve the existing model at the cost of extra review steps.

## Decision

Keep Git as default. Extend the opt-in initial creation exception to a verified high-level parent only under explicit kind-specific inventory, admission and create/get controls. Preserve direct ordinary stack creation. Require an independent reviewer, actual attempt, exact plan and current target registration for each child. Provide grouped inspection only. Retain the existing delegated retry contract where verified.

## Consequences and invariants

No mixed ownership, update, delete, cancellation, implicit execution retry, automatic compensation or batch approval. Reject conflicting privileges. A strict Git-only installation leaves direct off. Bind parent requester attribution to every derived child before a decision, deny if uncertain and audit each outcome. Independent approval does not confer technical authorization.

## Related decisions

Partially supersedes only the IaCStack-only resource restriction in 0021. Preserves 0002 and 0003 with the limited exception in 0021, typed evidence in 0017 and independent authorization in 0020.

[0002](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0002-gitops-proposals.md) · [0003](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0003-identity-operations.md) · [0017](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0017-native-composition-compatibility.md) · [0020](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0020-request-ownership.md) · [0021](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0021-intent-destinations.md)
