# ADR 0025 — Host-bound publishers with independent review readback

**Status** Accepted · 2026-12-30 UTC · Design decision only

**Product** IaC Stack for Backstage · [v0.4.0 baseline](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/release-0.4.0.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/c1ca7c596baeba5c4a5edb633bd305a4d054ee3d/ROADMAP.md) · [Related RFC](../design/rfc-host-publishing.md)

## Context

The current trusted actions construct specific provider clients internally. Adding a provider changes the plugin. Native actions can differ on existing branches, partial writes and review creation. A returned URL cannot establish what was proposed.

## Options considered

Embedding each provider in core creates recurring coupling. A free-form template action lets a requester redirect writes. Requiring a local plugin per provider duplicates available host integrations. Trusted startup bindings need explicit configuration and readback but can reuse official actions and independently deployed organization code.

## Decision

Keep trusted IaC Stack template entry points. Administrators bind a versioned writer and independent reader per destination in host startup. Use host integrations or a registered factory inside Scaffolder. IaC Stack reauthorizes, regenerates, compares and verifies. The organization owns protected independent review and synchronization. Require an exact remote diff and versioned receipt before confirming publication.

## Consequences and invariants

Translate approved existing mappings to optional host bindings and preserve legacy proofs. Keep original source pins and historical read identity. A provider change invalidates pending previews. Reject ambiguous history, caller-controlled actions, credentials or destinations. No auto-merge, forced ref, fallback push or blind recovery. Replacement must not require rebuilding IaC Stack.

## Related decisions

Partially supersedes 0002 only for construction and selection of provider-specific handlers. Retains 0002's trusted actions, byte parity and independent review, 0014 observation, 0015/0022 source integrity and 0021's exclusive exception.

[0002](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0002-gitops-proposals.md) · [0014](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0014-proposal-observations.md) · [0015](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0015-reviewed-catalog-snapshots.md) · [0021](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0021-intent-destinations.md) · [0022](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0022-preloaded-catalog.md)

Partially superseded by [ADR 0030](0030-authorized-scaffolder-flows.md) for creation receipts from explicitly bound customer workflows. Existing proof requirements remain in force for earlier routes.
