# ADR 0005 — Reusable versioned offerings and composed Golden Paths

- Status: Accepted
- Date (UTC): 2026-12-24 (retrospective record; original decision date not asserted)
- Product: IaC Stack for Backstage
- Baseline and sources: [main roadmap](../../ROADMAP.md), [v0.2 candidate catalog](https://github.com/iacstack/backstage-plugin-iacstack/blob/887132f793231e3b9b22e6201f14a9a1645b5a83/docs/catalog.md), [v0.1 Golden Paths](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/golden-paths.md).
- Related design: [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md); [roadmap](../../ROADMAP.md).
- Decision basis: Maintainer-approved design scope; this record does not approve release promotion.

## Context and problem

v0.1 uses four built-in types with fixed schemas. Distinct modules and playbooks need their own parameters and approved versions, at hundreds of offerings, without each addition requiring a plugin release.

## Options considered

Extend built-in types indefinitely; parse HCL, playbooks or scripts automatically; declare trusted versioned offering definitions in reviewed Git for both individual and composed requests. Parsing execution code guesses an interface and introduces coupling and security risk.

## Decision

Use platform-registered immutable offering IDs/versions with independently pinned definition content and module/playbook SHA, path, source and workflow alias. A Golden Path pins reviewed offering versions and a dependency graph; Git-reviewed new versions never alter older consumers. Author fixed, exposed, shared, context or default bindings; validate a restricted flat JSON Schema subset (string, integer, boolean, enum, default, bounded pattern, min/max, required, plain titles/descriptions). Validate on backend at registration/preview/submission, reject unsupported keys or expressions; emit deterministic strings into controller `spec.inputs` (preserve explicit zero/false; omit absent optional values without default). Shared values entered once are validated against all target schemas; scope, owner and environment are server-controlled. Allow only approved opaque secret references, never retrieve secrets. Treat modules as opaque; no source parsing, new CRD or controller changes.

## Consequences and guarantees

Scope search before count/filter/page; return lightweight metadata and fetch schema only upon selection. Support editing a published definition into a new version through reviewed PR, preview-as-squad simulation without task submission or impersonation, scoped new/deprecated version markers and explicit approval of publication pins. Existing versions and live stacks do not change automatically. Preserve legacy definitions through explicit reviewed mapping where supported; do not imply controller v0.5 runtime compatibility. Bounded input validation and reference-only policy reduce exposure but cannot detect every secret typed as text; administrators must enforce public configuration.

## Validation

Require matching individual/composed rendering, restricted schema validation, immutable pins, scope-isolated search and identical preview/proposal bytes. See the [candidate catalog guide](https://github.com/iacstack/backstage-plugin-iacstack/blob/887132f793231e3b9b22e6201f14a9a1645b5a83/docs/catalog.md) and [qualification](https://github.com/iacstack/backstage-plugin-iacstack/blob/887132f793231e3b9b22e6201f14a9a1645b5a83/docs/release-0.2.0.md).

## Related decisions

[ADR 0002](0002-gitops-proposals.md), [ADR 0006](0006-runtime-qualification.md), [ADR 0007](0007-dynamic-output-bindings.md).
