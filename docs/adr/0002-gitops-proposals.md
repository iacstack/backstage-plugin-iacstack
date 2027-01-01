# ADR 0002 — GitOps proposals through trusted Scaffolder actions

- Status: Accepted
- Date (UTC): 2026-12-24 (retrospective record; original decision date not asserted)
- Product: IaC Stack for Backstage
- Baseline and sources: [v0.1.0 SCM guide](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/scm.md), [Golden Paths](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/golden-paths.md).
- Related design: [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md); [roadmap](../../ROADMAP.md).
- Decision basis: Maintainer-approved design scope; this record does not approve release promotion.

## Context and problem

Self-service should preserve the organization's reviewed Git source of truth. Providers differ in their behavior under conflicts, lost responses and partial writes.

## Options considered

Write directly to Kubernetes; push/merge on behalf of requesters; implement generic SCM clients or reuse official Backstage provider modules behind a constrained action. Direct writes compete with GitOps; unrestricted provider actions can bypass scope and review.

## Decision

Use the trusted `iacstack:propose` and `iacstack:golden` actions to create a branch and PR/MR with native provider integrations. Administrators select exact allowed repository, host, protected branch, paths, source revision and workflow aliases. Recompute the preview under initiating identity before SCM writes; bind exact file bytes and target to a preview stamp; reject stale, unexpected or conflicting content. Read back the proposal and replay only if identity, revision and content match. Human review/merge and GitOps sync are independent.

## Consequences and guarantees

Git remains authoritative for durable changes; no direct apply, base writes, automatic merge, generic caller-controlled URLs/actions or arbitrary scripts. Authoring definitions is separate from consuming them. Require independently enforced protected merge validation; a preview is not authorization. Support only provider capabilities verified for the required contract.

## Validation

Verify preview/action byte parity, stale and conflicting proposal denial, exact replay and provider-specific write restrictions. Provider support and evidence are recorded in [SCM guide](../scm.md).

## Related decisions

[ADR 0003](0003-identity-operations.md), [ADR 0005](0005-versioned-offerings.md).

See [ADR 0021](0021-intent-destinations.md) for the limited 0.4.0 extension. Existing installations retain this contract.

Partially superseded by [ADR 0025](0025-host-publishers.md). All other guarantees remain in effect.

Partially superseded by [ADR 0030](0030-authorized-scaffolder-flows.md) for creation receipts from explicitly bound customer workflows. Existing proof requirements remain in force for earlier routes.
