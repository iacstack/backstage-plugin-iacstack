# ADR 0017 · Preserve typed native composition and review boundaries

Accepted · 2026-12-29 · Design decision for [0.4.0](../design/backstage-0.4.0.md) · [Roadmap PR 17](https://github.com/iacstack/backstage-plugin-iacstack/pull/17)

## Context and alternatives

Version strings alone cannot prove available APIs. Resolving dynamic values in Studio or retrying a failed write through a second API could change reviewed intent.

## Decision

Partially supersede the binding deferral in 0007 and 0011 solely for typed native public references on verified targets under [Controller ADR 0029](https://github.com/iacstack/iac-stack-controller/blob/3234ab12ce710f58af09a306e59cb2697152bfac/docs/adr/0029-native-public-output-composition.md). Keep every other deferral and the historical status of 0012. Confirm suggestions individually. Only the Controller resolves values. Preserve legacy bytes and bind approval to the effective profile. Keep workflowRef canonical.

## Consequences and validation

Require qualified discovery, lossless conversions and upgrade evidence before enabling a new representation. Test type and graph errors, changed references, missing APIs and stale approvals. Roadmap fixtures cannot enable beta or new aliases.

Related records · [0005](0005-versioned-offerings.md) · [0006](0006-runtime-qualification.md) · [0007](0007-dynamic-output-bindings.md) · [0010](0010-independent-catalog.md) · [0011](0011-native-offerings-and-runtime-matrix.md) · [0012](0012-public-output-composition.md)
