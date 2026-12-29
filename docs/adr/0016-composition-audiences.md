# ADR 0016 · Authorize direct use and composition independently

Accepted · 2026-12-29 · Design decision for [0.4.0](../design/backstage-0.4.0.md) · [Roadmap PR 17](https://github.com/iacstack/backstage-plugin-iacstack/pull/17)

## Context and alternatives

Requiring standalone access to every dependency exposes internal capabilities. Hiding cards leaves APIs accessible and duplicating catalogs creates drift.

## Decision

Evaluate authoring, direct access, path audience and each exact node-to-child binding for its destination on the server. Default to denial and repeat checks before publishing a proposal. Preserve the public contract and reviewable bytes without inheriting standalone authority.

## Consequences and validation

Migration requires comparing effective privileges. Verify search counts, direct URLs, group changes, pinned dependencies, preview equality and refusal after revocation. Keep operational decisions separate.

Related records · [0003](0003-identity-operations.md) · [0005](0005-versioned-offerings.md) · [0009](0009-authorized-areas.md) · [0010](0010-independent-catalog.md) · [0015](0015-reviewed-catalog-snapshots.md)
