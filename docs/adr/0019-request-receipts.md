# ADR 0019 · Persist request receipts in the Backstage host

Accepted · 2026-12-29 · [0.4.0 implementation contract](../requests.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/942afbc49fb5b2e0dee71561ea6e1732fb1da74f/ROADMAP.md)

## Context

Scaffolder retention can end before a composite request is resolved. Copying the execution state into the portal would create a second authority.

## Decision

The backend owns transactional receipts in the plugin database. Reserve the task and all final names before submission. A lost response leaves an uncertain receipt that cannot be resubmitted automatically. This supersedes the task-only history assumption in ADR 0014 for opted-in consumers. Preserve provider verification and read current state on demand.

## Consequences and verification

Protect backups and rehearse recovery. Test K01, K03 and L04 with duplicate workers, a restart and a partial delivery. A stack name alone cannot repair a missing UID.

Related decisions · [0001](0001-backstage-client-boundary.md) · [0004](0004-evidence-and-topology.md) · [0014](0014-proposal-observations.md)

Partially superseded by [ADR 0030](0030-authorized-scaffolder-flows.md) for creation receipts from explicitly bound customer workflows. Existing proof requirements remain in force for earlier routes.
