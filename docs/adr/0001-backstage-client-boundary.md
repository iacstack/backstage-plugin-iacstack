# ADR 0001 — Native Backstage client, not an execution plane

- Status: Accepted
- Date (UTC): 2026-12-24 (retrospective record; original decision date not asserted)
- Product: IaC Stack for Backstage
- Baseline and sources: [v0.1.0 README](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/README.md), [installation](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/docs/install.md).
- Related design: [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md); [roadmap](../../ROADMAP.md).
- Decision basis: Maintainer-approved design scope; this record does not approve release promotion.

## Context and problem

Platform engineers and squads need a single portal for governed infrastructure consumption and operations without adopting another execution framework.

## Options considered

Build an independent portal or controller-side UI; use only generic Backstage Kubernetes views; integrate a framework-native client. Independent execution and state storage duplicate responsibilities; generic views cannot express the IaCStack contract.

## Decision

Maintain an independently versioned TypeScript plugin for Backstage's new frontend and backend systems, including an IaC Stack page, Catalog Infrastructure entity extension and trusted Scaffolder module. Kubernetes API remains the infrastructure contract. The controller owns admission, reconcile, lifecycle, dependency scheduling, technical authorization and results; execution engines own workflow steps. The portal presents both self-service and authorized operations. It never executes Terraform/OpenTofu/Ansible, performs direct apply, mutates stack spec/status or executor workflows, or requires Grafana or Policy Gate.

## Consequences and guarantees

Backstage is opt-in and host-native, not a fork or prerequisite for the controller. No new infrastructure database, catalog CRD or browser Kubernetes credentials. Packages and release pipelines remain independent. Runtime capabilities must be confirmed, not inferred from a version label.

## Validation

Verify native page, entity tab, provider actions and controller-bound commands in an integrated host. See the [qualification record](../qualification.md) for tested boundaries.

## Related decisions

[ADR 0002](0002-gitops-proposals.md), [ADR 0003](0003-identity-operations.md), [ADR 0006](0006-runtime-qualification.md).
