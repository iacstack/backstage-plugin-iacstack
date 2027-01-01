# ADR 0024 — Durable registration and bounded delivery evidence

**Status** Accepted · 2026-12-30 UTC · Design decision only

**Product** IaC Stack for Backstage · [v0.4.0 baseline](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/release-0.4.0.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/c1ca7c596baeba5c4a5edb633bd305a4d054ee3d/ROADMAP.md) · [Related RFC](../design/rfc-request-access.md)

## Context

A Scaffolder acknowledgement may precede a journal row. A task can expire or a response can be lost. Reissuing a mutation to recover a screen can create duplicate delivery. Polling cannot make missing evidence fresh.

## Options considered

Task-only history loses continuity. Mirroring runtime and attempts duplicates Controller retention and authority. Durable registration before dispatch adds a database transition and requires explicit reconciliation when a browser stops between steps.

## Decision

Register a confirmed tracked order transactionally before dispatch. Authorize one dispatch, bind at most one verified task and fence writes before side effects. Preserve immutable delivery facts separately from live per-source observations. Limit journal persistence to ownership, submission, proposal, review, sync and admission correlation. Obtain runtime status and attempts from authoritative readers. Schedule opt-in bounded maintenance in the host.

## Consequences and invariants

Use additive migrations, preserve existing receipts and task-only legacy paths, and invalidate stale previews at cutover. Protect reservations across replicas. No retry from response loss. Keep unresolved and active orders. A closure cannot release an attribution requirement. Purge only after both windows and independently safe closure. Never reconstruct expired history by name. No raw payload, plan, log, secret, state or execution archive.

## Related decisions

Extends 0019 and 0020. Preserves 0014's separation of observed Git state and receipt and 0004's evidence boundary. Changes the point of registration for tracked submissions only.

[0004](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0004-evidence-and-topology.md) · [0014](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0014-proposal-observations.md) · [0019](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0019-request-receipts.md) · [0020](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0020-request-ownership.md)
