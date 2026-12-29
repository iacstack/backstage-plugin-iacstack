# ADR 0003 — Backend authorization and bound operational requests

- Status: Accepted
- Date (UTC): 2026-12-24 (retrospective record; original decision date not asserted)
- Product: IaC Stack for Backstage
- Baseline and sources: [installation authorization](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/install.md#authorization), [retry design](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/retry.md).
- Related design: [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md); [roadmap](../../ROADMAP.md).
- Decision basis: Maintainer-approved design scope; this record does not approve release promotion.

## Context and problem

Multi-cluster operational controls include reconcile, OnDemand requests and human approvals. A portal identity is not inherently entitled to every Kubernetes action.

## Options considered

Use an unrestricted backend account or a browser-held credential; rely on Catalog ownership; enforce host authentication and explicit backend grants alongside real Kubernetes identity and RBAC.

## Decision

Enforce authenticated user, Backstage permission policy, canonical-user mapping to a verified low-privilege Kubernetes subject, explicit cluster/namespace scope and RBAC. Ownership and labels are UX context, not access control. Backend fails closed on missing permission, identity, deployment or target evidence. Separate designer/requester/operator/reviewer privileges. Submit only controller-defined operations: existing reconcile slot, immutable run/decision or compatible retry request. Bind decision to reviewed attempt/plan and required change fields; approval is not technical authorization or claim. Retry uses controller eligibility and immutable request snapshot with exact readback on ambiguous delivery.

## Consequences and guarantees

Do not grant Secrets, stack mutation, executor mutation, impersonation or cluster-admin. No browser credentials, shell execution, blind retry or generic proxy. Admission remains necessary when users access Kubernetes directly outside the broker. Audit attribution depends on maintaining canonical identity mapping; enforce independent reviewers and host policy.

## Validation

Verify denied scopes, role separation, real RBAC subjects, attempt binding, concurrent submission and immutable readback; see [qualification](../qualification.md) and [retry](../retry.md).

## Related decisions

[ADR 0002](0002-gitops-proposals.md), [ADR 0004](0004-evidence-and-topology.md), [ADR 0006](0006-runtime-qualification.md).

See [ADR 0021](0021-intent-destinations.md) for the limited 0.4.0 extension. Existing installations retain this contract.
