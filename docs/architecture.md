# Architecture

## 0.5 development boundary

A tracked confirmation registers the order before dispatch. For [repository integrations](scm.md) the winning client can start one protected task. For an [authorized workflow](scaffolder-flows.md) the backend dispatches on behalf of the user. The platform owns the destination, template, policy and credentials. [ADR 0030](adr/0030-authorized-scaffolder-flows.md) allows a workflow declaration for creation only. It preserves the independent checks for existing repository proofs.

[My Requests](requests.md) separates the durable receipt from live observations. A validated link is optional. Review belongs to a particular Git head. Merge and synchronization are independent signals. The Controller may report progress through a separately verified admission and live object even if both signals are absent. The portal cannot grant plan authority from a Git review or infer execution from a task.

A named user retains one Kubernetes subject per scope. When a scope uses
`groups`, each subject needs a `groupGrants` entry with the current Catalog
UID and a permitted action list. Intersect the selected rule with the user's
actions and explicit Permission decisions. Select one rule by setting
`groupGrant` on the user when memberships overlap. Ambiguity denies access.
Use `sharedNamespace: true` only for named request observations, with no fleet
rights. Configure isolated namespaces for inventory and operational roles.

Catalog groups also require an immutable `groupUid`, configured under
`history` for tracked requests. Require both UserInfo membership and the live
Catalog Group's `hasMember` relationship during HTTP requests and task execution.
Migrate all mapped groups and reviewer UIDs before restarting replicas.
See [scope example](../examples/app-config.yaml), [catalog example](../examples/central-catalog.yaml)
and [access decisions](adr/0023-request-scope.md).

## v0.2.6 development boundary

[ADR 0010](adr/0010-independent-catalog.md) adds a central path alongside the original scope-bound configuration. The HTTP broker and Scaffolder resolve the same host principal, permissions, catalog rule and public context. Design reads and proposes against the definition repository. Consumption reads that repository and proposes against a separately pinned destination base. The renderer validates typed primitives and delegates the wire format to a [versioned encoder](../plugins/backend/src/wire.ts). Central paths never construct a Kubernetes client. [Configuration and migration](central-catalog.md) cover old pins and merge checks.

IaC Stack for Backstage is an opt-in client of existing Kubernetes contracts and host services. See [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md), the [ADR index](adr/README.md) and [roadmap](../ROADMAP.md). This document maps responsibilities; [installation](install.md) and release evidence govern support.

```mermaid
flowchart LR
  U[Users] --> F[Native Backstage page and Catalog]
  F --> B[Backend permission broker]
  F -->|Authorized client dispatch| S[Trusted Scaffolder]
  B -->|Authorized workflow dispatch| S
  S --> G[Git proposal and independent review]
  G --> CD[GitOps sync]
  CD --> K[Kubernetes API and RBAC]
  B --> K
  K --> C[Controller lifecycle and authorization]
  C --> E[Execution engine]
  E --> T[Terraform / OpenTofu / Ansible]
  E --> K
  B --> A[Authorized retained evidence]
```

| Responsibility | Owner and implementation |
| --- | --- |
| Native page, entity Infrastructure and scoped fleet | [frontend](../plugins/frontend/src/index.tsx), [operations](../plugins/frontend/src/Operations.tsx); no credentials in browser |
| Permission, authenticated Kubernetes subject, scope, runtime compatibility | [access](../plugins/backend/src/access.ts), [router](../plugins/backend/src/router.ts); no superprivileged portal account |
| Controller projections, immutable requests and bound human review | [contract](../plugins/backend/src/contract.ts), [commands](../plugins/backend/src/commands.ts), [retry](../plugins/backend/src/retry.ts) |
| Versioned offering definitions, schema, graph and render | [catalog](../plugins/backend/src/catalog.ts), [offering](../plugins/backend/src/offering.ts), [catalog guide](catalog.md); fixed/exposed/shared/context/default data, not executable definitions |
| SCM publishing and revalidation | [scaffolder](../plugins/backend/src/scaffolder.ts), [SCM](../plugins/backend/src/scm.ts), [SCM guide](scm.md); frozen target and files, no base writes or automatic merge |
| Retained history and verified provenance | [evidence](../plugins/backend/src/evidence.ts), [trace](../plugins/backend/src/trace.ts); fail closed, no parallel archive or inferred result |

In v0.3 development, [ADR 0012](adr/0012-public-output-composition.md) adds opt-in typed outputs to the central catalog. The [0.8.5 walkthrough](golden-path-085.md) covers the binding and the separate authorized public status projection. The renderer emits same-namespace inputRefs. Resolution belongs to the controller.

In the legacy flow, a caller selects authorized offerings and destinations. The backend reads reviewed immutable Git definitions and source pins, validates typed values with a restricted JSON Schema and renders deterministic string inputs. Golden Paths compose named nodes, shared parameters and declared dependencies, not runtime output values. Preview must match the Git proposal. Human Git review and CD sync are independent; neither equals a controller authorization or apply. Operational commands target only the controller's supported request/decision contract. Unknown observations, partial connectivity and expired evidence remain visible.

The published v0.2.0 targets only controller v0.6.0, with the exact official mapping documented in [qualification](release-0.2.0.md). Lab results do not certify production compatibility. Argo Workflow evidence is the supported adapter; controller Tekton support does not imply portal Tekton evidence or decisions. Future adapter work requires explicit design and qualification. No Grafana/Policy Gate dependency, new CRD, state database, arbitrary executable form or automatic version upgrade.

See [qualification runbook](qualification-runbook.md) for CI/release and [EKS smoke](eks-smoke.md) for opt-in cloud transport checks.

## Reading retained Argo evidence in the v0.3 development branch

Operations and Review share [one Workflow reader](../plugins/backend/src/evidence.ts). A referenced run names its template in `spec.workflowTemplateRef`. A native registration carries a frozen [inline definition](../plugins/backend/src/argoInline.ts). For the current attempt its annotation must agree with the Controller snapshot, including the template UID, account UID, mapping and digest. Earlier attempts use their own retained binding in the authorized execution namespace. The reader checks the original intent, attempt name and definition digest without looking up the live template. Missing evidence can make history partial.

Review still requires the current managed gate, published artifact and matching preview for native registrations. The receipt uses the existing actor, stack version, gate and content. After a local build, run `npx --offline tsx --test tests/argo-inline-http.ts` for the compiled GET routes with a local fixture. This verifies the read path only. See [ADR 0004](adr/0004-evidence-and-topology.md).
