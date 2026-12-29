# ADR 0015 · Resolve reviewed catalog snapshots

Accepted · 2026-12-29 · Design decision for [0.4.0](../design/backstage-0.4.0.md) · [Roadmap PR 17](https://github.com/iacstack/backstage-plugin-iacstack/pull/17)

## Context and alternatives

Copying metadata into host configuration requires restarts and can diverge from Git. Webhook delivery or finding a file cannot prove approval.

## Decision

Keep static registries. Allow an opted-in trusted GitHub source to derive immutable pins from a coherent protected revision. Check each definition against reviewed bytes. Keep audience and destination approval separate from authoring and deployment. Apply the same pin checks on refresh and use.

## Consequences and validation

Reads scale with catalog size. Bound the tree and fail closed on incomplete history, conflicting metadata or moving revisions. Exercise concurrent refresh, changed paths and missing owner approval. Discovery cannot grant execution, change a runtime profile or enable overrides.

Related records · [0002](0002-gitops-proposals.md) · [0005](0005-versioned-offerings.md) · [0010](0010-independent-catalog.md) · [0011](0011-native-offerings-and-runtime-matrix.md) · [0016](0016-composition-audiences.md)

See [ADR 0022](0022-preloaded-catalog.md) for the limited 0.4.0 extension. Existing installations retain this contract.
