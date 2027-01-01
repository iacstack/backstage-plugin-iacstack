# ADR 0023 — Request-scoped access without fleet privileges

**Status** Accepted · 2026-12-30 UTC · Design decision only

**Product** IaC Stack for Backstage · [v0.4.0 baseline](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/release-0.4.0.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/c1ca7c596baeba5c4a5edb633bd305a4d054ee3d/ROADMAP.md) · [Related RFC](../design/rfc-request-access.md)

## Context

Group history and catalog grants already exist, but operational scopes resolve a named user and treat scope groups mainly as a presentation hint. Git delivery observation currently relies on broad operational verbs. A requester needs progress without namespace-wide inventory or reviewer authority.

## Options considered

Granting fleet and filtering in the browser exposes excess data. A shared cluster reader weakens attribution. Relying on a static group reference misses revocation and recreation. An explicit request projection needs more authorization checks but narrows each read.

## Decision

Resolve canonical users and pinned Catalog groups server-side. Require current membership, one complete grant, matching tenant and destination, specific permission and independent mapped identity/RBAC for cluster evidence. Enforce the predicate before query, joins, counts, pages, caches, links and decisions. Make My Requests the default authorized requester area. The minimal observation grant never grants Operations. Keep separate authority for artifacts, task contents and review.

## Consequences and invariants

Retain individually mapped credentials. Preflight historical scope.groups, pin immutable UIDs and review any intended user-only exception as a separately configured scope. Fail closed on conflicting roles or missing evidence. Never combine partial grants. A revoked group cannot recover data through an old link or cursor. Overlapping groups, cross-cluster names and direct API access must have the same isolation as the UI.

## Related decisions

Extends 0003, 0016 and 0020. Replaces only the use of configured scope groups as a display hint for migrated group scopes. Preserves individual attribution and the proposed area separation of 0009.

[0003](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0003-identity-operations.md) · [0009](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0009-authorized-areas.md) · [0016](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0016-composition-audiences.md) · [0020](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0020-request-ownership.md)
