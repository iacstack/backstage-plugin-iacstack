# ADR 0004 — Contract-backed operational evidence and declared topology

- Status: Accepted
- Date (UTC): 2026-12-24 (retrospective record; original decision date not asserted)
- Product: IaC Stack for Backstage
- Baseline and sources: [v0.1.0 qualification](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/qualification.md), [display rules](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/ux-verification.md).
- Related design: [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md); [roadmap](../../ROADMAP.md).
- Decision basis: Maintainer-approved design scope; this record does not approve release promotion.

## Context and problem

Operators need useful fleet and execution visibility even with multiple clusters, missing data or expired workflow evidence.

## Options considered

Store all executions in a portal database and infer health from executor phases; copy Grafana into the portal; project the authorized Kubernetes and executor evidence on demand. A separate store creates another retention/security contract and may yield conflicting truth.

## Decision

Use the controller contract for stack status, drift, lifecycle, governance and requests; executor state alone never proves an infrastructure result. Display observed/stale/unknown and unavailable data explicitly, not fabricated zeroes or success. Identify resources by cluster, namespace, name and UID, and bind evidence to the actual attempt and executor UID. History is limited to retained, authorized evidence; the portal is not an archive. Topology follows declared same-namespace `spec.dependsOn` edges, never inferred cloud dependencies. Downstream counts represent declared relationships, not predicted changes.

## Consequences and guarantees

Use bounded on-demand text evidence, allowed artifact names, trustworthy links and fail-closed scope checks. Keep unavailable history unavailable; operators configure retention separately. Fleet and Catalog entity views share the authorized projection. v0.2 roadmap adds My Squad, grouped cluster health, cleaner execution steps, structured governance/evidence and provenance links; none broadens authority.

## Validation

Compare projections with controller/CLI observations; test missing evidence, cross-scope failures, stale identities and declared dependency graphs. See [qualification](../qualification.md).

## Related decisions

[ADR 0001](0001-backstage-client-boundary.md), [ADR 0003](0003-identity-operations.md).
