# ADR 0011 · Native offerings and runtime matrix

Accepted · 2026-12-25 · Design decision. Runtime validation pending.

## Context and alternatives

The 0.2 encoder deliberately produces strings. Changing existing offerings would alter reviewed Git bytes.

## Decision, consequences and validation

Supersede only the 0.3 reservation in ADR 0007. Dynamic bindings remain deferred. Use portal.iacstack.io/v1alpha3 for new typed offerings with exact source and destination pins. Preserve legacy bytes. Reject incompatible writers and compare preview with the trusted Scaffolder output. ADRs 0009 and 0010 remain Proposed.

[Design](../design/catalog-v1alpha3.md) · Related decisions [0001](0001-backstage-client-boundary.md), [0002](0002-gitops-proposals.md), [0003](0003-identity-operations.md), [0005](0005-versioned-offerings.md), [0006](0006-runtime-qualification.md), [0007](0007-dynamic-output-bindings.md), [0008](0008-single-release-path.md), [0009](0009-authorized-areas.md), [0010](0010-independent-catalog.md)

- [ADR 0012 · Native public outputs in Golden Paths](0012-public-output-composition.md) · Proposed for Controller 0.8.5.

[ADR 0017](0017-native-composition-compatibility.md) supersedes only the deferral of verified typed native public references. All other binding restrictions remain.
