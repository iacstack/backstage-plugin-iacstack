# Multi-SCM development results

The runtime and provider tests are in [e541539](https://github.com/iacstack/backstage-plugin-iacstack/commit/e541539cf71eb770ed635230221672181b951486). The browser, test host and local diff harness are in [283af4d](https://github.com/iacstack/backstage-plugin-iacstack/commit/283af4d531a78cf3790c5c87c3afa2e4dd562902). This pass used the [provider matrix](scm.md), the existing lab branch at [fb0aeea](https://github.com/iacstack/backstage-plugin-iacstack/tree/fb0aeeae07c927a66f3c948d83dcf71e348a285d) and the [GitOps example](https://github.com/iacstack/backstage-plugin-iacstack/tree/17c910e52f32ed37af0fad5686e399441350d3ba). It preserves [earlier results](qualification.md). Earlier PRs predate these adapters.

## Results

Node 24.24.0. Lint, both builds and package dry run passed. Automated tests **43 passed, 0 failed, 0 skipped**. The runtime audit reported eight moderate advisories and no high or critical finding. The scenario matrix counts each row once and separately from automated test cases. **12 passed, 0 failed, 4 deferred**.

| ID | Development result | Scope and boundary |
| --- | --- | --- |
| 01 | Pass | A disposable Backstage host loaded both provider modules and confirmed both native action IDs. The separate IaC Stack host registered exactly the two governed IDs. |
| 02 | Pass | Installed GitHub, Enterprise and GitLab handlers and SDKs exercised through intercepted HTTP. File bytes, allowlists, stale base, alternate extensions, bad output, races, orphan recovery, fork refusal and unsupported providers covered. Parallel identical proposals produced one winner. |
| 03 | Pass | Existing single and compound templates in the compiled Scaffolder module. Separate Kind users, wrong scope refused, one and four matching JSON files, simulated GitHub. |
| 04 | Pass | Edge, GitHub transport. Builder DAG, cycle rejection, author-only definition, published choice, three editable fields, invalid scope and fixed-field injection denied. Four YAML paths and contents matched the preview. |
| 05 | Pass | Same browser assertions with GitLab transport. Both providers rejected the wrong template, stamp, identity and duplicate. Zero stacks before CD. |
| 06 | Pass | Local Git diff of four newly added files, 110 added lines. Definition and manifests matched the five blobs of the pinned GitOps example. Real GitHub read via the configured SDK matched all four regenerated YAMLs. |
| 07 | Pass | Argo CD Core synchronized only the pinned example directory into a separate Kind cluster. Synced and Healthy. Network, EC2, RDS and Ansible each Ready with NoChanges. Graph matched. Both assigned users had read-only Kubernetes roles. |
| 08 | Pass | East and west with v0.5.0. CLI and plugin matched state, reason and drift for 100 stacks. Local p95 36 ms over 20 measured reads after two warmups. Wrong token, partial scope, recovery and effective RBAC passed. |
| 09 | Pass | v0.5.0 denied retry. OnDemand reached Verified with nine steps. Forbidden override, reviewer execution, stale request and cross-squad access denied. Concurrent reconcile returned 200 and 409, then Ready with NoChanges. |
| 10 | Pass | Browser fleet with five subsequent test stacks, Catalog scope, dependencies, retained history, steps and authorized log text. Anonymous refresh returned the expected 404 in the test app, which uses a synthetic sign-in boundary. |
| 11 | Pass | Controller [39539fc](https://github.com/iacstack/iac-stack-controller/tree/39539fc45fab413bbf6b64b2ef5909c80e5d18f1) in west. Two HTTP 200 responses, one retry UID, sequence 2 attempt 1, Succeeded and NoChanges. Separately, UI cancel sent zero commands, confirmation produced ManualRetry and RunSucceeded, original remained Failed. Fresh mobile readback passed. |
| 12 | Pass | Managed review summary and exact workflow binding checked. Requester, bad plan, bad receipt and missing required field denied. Automated technical Approve and Reject both Delivered. Both review-only workflows ended Blocked without a claim or apply stage. |
| 13 | Deferred | Live provider writes, repository protection and independent human PR or MR review. No new public proposal, merge or publication. |
| 14 | Deferred | Real corporate IdP and full production task queue. Browser task submission was routed to a local test host with a synthetic task and real registered handlers. |
| 15 | Deferred | Actual human managed approval journey. Technical role checks cannot establish that a person reviewed a change. |
| 16 | Deferred | Coordinated final controller, CLI, CRD and companion candidates. No independent qualification or release. |

The controller v0.5.0 source was [441065d](https://github.com/iacstack/iac-stack-controller/tree/441065d5efef9e6b9236f6c97954dec6258b4d0a). The development controller used local digest `sha256:24f59a300307a620347f517859c8a7f42c914b76480a262826301d9120d9686a`. The first baseline check during a rollout returned IncompatibleRuntime and stopped before submission. Once both replicas were ready the full retry scenario passed. The first diff capture attempted to reuse a single-page browser context. The harness now opens an independent page. Both browser paths passed after the correction.

## Browser evidence

[01 Fleet](media/scm/01-Frota.png) · [02 Builder](media/scm/02-Builder-DAG.png) · [03 Requester](media/scm/03-Squad.png) · [04 Preview and task acknowledgement](media/scm/04-Previa-Resultado.png) · [05 Local diff](media/scm/05-Diff-Git-Local.png)

The first four images are unedited captures from the test portal. The fifth is a browser rendering of the local Git diff, labeled with the simulated transport. It is not a provider page. The GitHub and GitLab writes, task queue and transition to a published version were simulated. Argo CD consumed an already available commit containing byte-identical examples. The offline workflows ignore the illustrative module repository and provision no cloud resources.

## Gate for the next stage

Coordinate all three revisions before the next pass. Recheck exact attempt identity, closure and uncertainty diagnostics, capabilities, effective user and target access, managed approval continuity and release compatibility. For each live SCM, use a protected private lab with a scoped backend identity and independent reviewer. Inspect the task, diff, denied duplicate and denied base update before permitting any broader rollout.
