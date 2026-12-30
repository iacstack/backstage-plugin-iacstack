# ADR 0026 — Versioned Controller capabilities and singular platform intent

**Status** Accepted · 2026-12-30 UTC · Design decision only

**Product** IaC Stack for Backstage · [v0.4.0 baseline](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/release-0.4.0.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/c1ca7c596baeba5c4a5edb633bd305a4d054ee3d/ROADMAP.md) · [Related RFC](../design/rfc-controller-adapters.md)

## Context

Native public references on ordinary stacks are distinct from high-level platform intent. A version label cannot prove contract availability. Re-implementing template resolution or consumer impact would give clients conflicting results.

## Options considered

Always render ordinary stacks in Backstage and support only the historical model, or create parallel renderers for the new catalog. Both make the portal the authority for expansion. An adapter per verified capability requires coordinated contracts while preserving the Controller as the single interpreter.

## Decision

Leave direct IaCStack paths and immutable definitions intact. Consume authorized versioned catalog schemas, author reviewed new versions and serialize one IaCStackComposition when supported. Controller alone resolves children, actual impact and bounded attempt receipts. Read per capability and object identity. Fail explicitly when unavailable. No implicit conversion or fallback.

## Consequences and invariants

Require artifact and discovery checks independently of version. Preserve raw identity, native JSON, public-only output constraints, canonical workflowRef and older bytes. Make Builder migration an explicit new version with comparison. Never infer impact from topology, copy runtime values into Git, expose private capabilities or duplicate execution history. The optional CRD belongs to Controller, with no portal dependency.

## Related decisions

Extends 0001, 0004–0006 and 0017. Keeps the limited supersession of 0007/0011 by 0017 and the proposed status of 0012. Refines 0005's portal rendering only for explicitly selected Controller-native templates. See [Controller direction](https://github.com/iacstack/iac-stack-controller/blob/3ef4576f6629e37d27934b1165a0c1c962f33359/docs/roadmap-v0.9.0-platform-intent.md).

[0001](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0001-backstage-client-boundary.md) · [0004](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0004-evidence-and-topology.md) · [0005](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0005-versioned-offerings.md) · [0006](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0006-runtime-qualification.md) · [0007](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0007-dynamic-output-bindings.md) · [0011](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0011-native-offerings-and-runtime-matrix.md) · [0012](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0012-public-output-composition.md) · [0017](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/adr/0017-native-composition-compatibility.md)
