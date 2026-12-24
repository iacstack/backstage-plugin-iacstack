# V1 qualification record

This page preserves the original v0.5.0 observations. See the [subsequent development matrix](retry.md#development-results) for the pinned controller retry, the repeated Kind suite, delivery-only technical decisions and the remaining gates. There has been no integrated promotion.

The [Golden Path extension](golden-paths.md#development-verification) adds a six-scenario Kind and browser check with a separate deferred human review. Its final suite count includes the 21 automated checks from the retry development pass.

**Decision: keep this candidate in review.** No npm publication, directory submission, merge or production deployment. The cases below are bounded integration results. An observed scenario does not certify every variant in the RFC.

## Environment and evidence boundary

- Controller [main design snapshot](https://github.com/iacstack/iac-stack-controller/tree/3787f54a57fdf9acd8ccf779e90e4f6153efa0ed/docs/design) and [v0.5.0 runtime](https://github.com/iacstack/iac-stack-controller/tree/441065d5efef9e6b9236f6c97954dec6258b4d0a), published CRDs and Helm chart. Controller image digest `sha256:aa233d5644b4127e0ab9e7256a67f01981cb21dcbf05fcb8734086350be1f84e`. OpenTofu runner digest `sha256:f59b964617e1a3fa7fab1f2b8647963e02306befbf624f54847bc8cfaf8543a5`, with kubectl added locally for Day 2. The CLI used for comparison was extracted from the published runner.
- Windows, WSL Ubuntu 26.04 and Docker Desktop 29.9.3. Two isolated Kind nodes using Kubernetes 1.35.0, Argo Workflows 4.1.7 chart 2.0.20 and Argo CD Core 3.6.7 chart 10.20.13. No AWS, EKS, Grafana or Policy Gate. Preview aliases run a provider-free local OpenTofu check. They neither provision EC2 and databases nor configure machines through Ansible.
- Node 24.24.0, React 18.3.1, Frontend Defaults 0.5.9, Frontend Plugin API 1.1.0, Catalog 2.2.0, Catalog React 4.1.0, Backend Plugin API 1.12.1 and Scaffolder Node 2.0.0. Package versions are locked, with no universal Backstage version claim.
- The Backstage reference app loads the compiled exports. The test host supplies synthetic Backstage principals, an allow policy and an example System entity. Distinct Kubernetes identities and RBAC, Workflows, CLI, GitHub PRs and CD sync were real. The Scaffolder module was invoked in a test host with a supplied task context. A complete Scaffolder UI task, corporate sign-in and a pre-existing external portal were not exercised.
- [Reproduce](lab.md) · [Fleet](media/fleet.png) · [Entity tab](media/entity.png) · [Topology](media/topology.png) · [History and Pod log](media/evidence.png) · [Mobile filter](media/mobile.png). The browser captures show 107 records globally after CD previews and the review example, 106 in the east-only entity view. Timings below predate those final additions.

## Acceptance matrix

| Case | Observations | Remaining scope |
| --- | --- | --- |
| B01 | Real Backstage page, navigation and Catalog Infrastructure tab loaded on Edge. The plugin backend served queries and commands. | External host and enterprise policy |
| B02 | Module opened [single proposal #3](https://github.com/iacstack/backstage-plugin-iacstack/pull/3). Argo CD synced `8619e41738861164527b0d5088e64ada03653e54` in Kind. The controller reached Ready/NoChanges. | No protected merge or full task UI |
| B03 | [Compound proposal #4](https://github.com/iacstack/backstage-plugin-iacstack/pull/4) at `7c777f2f48a09fd9738db461a6afd7ae9bb99383` synced and all four stacks reached Ready/NoChanges. The first render also showed DependencyBlocked before predecessors finished. | Business-specific output exchange and failed branch recovery |
| B04 | State, reason and driftPending matched the CLI for 100 and 106 stacks. Browser filtering and pagination component tested. | Longer load and real drift exercise |
| B05 | Same-name local-day2 in two clusters. Beta denied east. Missing CA on one connection returned Unavailable with no count, the other succeeded. Restoring its configuration recovered. | Sustained network partition |
| B06 | Unit fixtures distinguish Deny, RequireApproval, AutoApply and old Workflow UID. Verified and NoChanges appeared in Kind. | Live Gate decisions and technical error matrix |
| B07 | Real saved local plan, Pending managed gate, Workflow-bound private review over TLS, required CHG and requester 403. Approve and Reject envelopes tested only in memory. | A human must exercise both decisions on separate plans and observe delivery, grant, claim, apply and rejection. No decision was sent. |
| B08 | Unit tests cover replaced Workflow, node, plan, expiry, wrong fields and changed review bytes. | Live decision concurrency |
| B09 | Two simultaneous slot commands produced HTTP 200 and 409. One increment was accepted and its linked attempt ended Ready/NoChanges. | Live lost-response trial |
| B10 | The initial definition was Idle. An install on local-a returned Succeeded/Verified and a claim. Later distinct requests returned Succeeded/NoChanges with unchanged generation. | Continuous individual run against a separate real workflow |
| B11 | Real target outside inventory, stale snapshot and reviewer-as-requester denied. Payload comparisons and immutable name recovery have unit coverage. | Exhaustive live precondition and automatic retry cases. Delegated retry unavailable on v0.5.0 and exercised separately on the development SHA |
| B12 | Nine nodes on the Day-2 run. Authorized preview Pod log in the browser. The published count summary was available from Argo Server both before and after deleting the completed plan Pod. | Object-store retention and archive expiry. The lab uses a sanitized inline Argo output |
| B13 | Kubernetes self-reviews deny approval create to requester, run create to reviewer, stack patch and another slot. Misbound user token refused. Direct HTTP and Scaffolder scope negatives tested. | Organization identity and admission policy evaluation |
| B14 | Missing CA, 403 and 409 tested. Unsafe text markers, escaping, unknown input, transport failure and immutable conflict covered by tests. | Full fault injection, ingress limits and independent security review |
| B15 | No install-time stack edits. Runtime mismatch test and actual v0.5.0 discovery. | Rolling upgrade of an existing host |
| B16 | Automated user paths only. | Unassisted external user study and screencast |
| B17 | History joined retained Workflow and request references. A slot after the individual run had its own outcome. | Archive, real retry retention and recreation matrix |
| B18 | Four clickable nodes and accessible list derived from same-namespace dependsOn. Unit coverage for cycles and same names across clusters. | Large topology UX |

Both public exercise PRs target `lab-gitops-v1` and were left open without merge. Argo CD was pinned to the fixture commits with an IaCStack-only AppProject. No live environment follows unreviewed branch tips. The corresponding test task identifiers were `aa3f8f8d-3a25-4fd9-bf76-0446fe769425` and `53f117c5-66a2-4854-acc7-e44da27e18c2`.

## Latency and security

Twenty sequential HTTP reads after two warm-ups on the local test backend. A one-page namespace uses one SelfSubjectReview and one stack list per request. Two namespaces therefore use four Kubernetes calls by design. No Pod or Workflow requests on the fleet path. RSS is the Node process sample after the loop, including the Backstage host.

| Stacks | Sorted elapsed milliseconds | p95 | RSS |
| --- | --- | --- | --- |
| 100 | 12, 13, 13, 13, 13, 13, 14, 14, 14, 14, 15, 16, 16, 17, 17, 23, 24, 30, 32, 42 | 32 ms | 285 MiB |
| 106 | 19, 20, 20, 21, 21, 22, 22, 23, 23, 24, 25, 25, 25, 25, 26, 26, 27, 29, 34, 39 | 34 ms | 264 MiB |

Production-dependency audit after upgrading Zod found zero high or critical and eight moderate package findings, including transitive PrismJS and UUID paths. Counts include dependent packages. Review these with the host's dependency owners before release. CI enforces the high threshold. The optional Kind workflow is separate from ordinary CI. The observed Kind evidence is local.
