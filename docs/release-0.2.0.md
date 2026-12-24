# v0.2.0 qualification

The [integration PR](https://github.com/iacstack/backstage-plugin-iacstack/pull/8) records the review and CI status. Use the [GitHub releases page](https://github.com/iacstack/backstage-plugin-iacstack/releases) to confirm publication before installing archives. A successful package rehearsal alone does not publish a release. The [previous version](release-0.1.0.md) remains separate.

## Official artifacts

The [qualified package code](https://github.com/iacstack/backstage-plugin-iacstack/commit/3ecea9db2d16e9e2f3d6dd1da26abb928ce96e98) binds to [controller v0.6.0](https://github.com/iacstack/iac-stack-controller/releases/tag/v0.6.0) from [publication run 51663541649](https://github.com/iacstack/iac-stack-controller/actions/runs/51663541649). The tag resolves to `ec20cee51f28b1d1ff482939f8c433f3ed59cad6`. A source comparison of api, internal, cmd and config/crd with the earlier test SHA found no differences. Both clusters exposed seven CRDs and two ready controller replicas at the official digest.

| Artifact | Verified reference |
| --- | --- |
| Controller | `ghcr.io/iacstack/iacstack-controller@sha256:d0845b7e6b74953954b714611e6e289a2362ce2a56c3a8525283ac49687cc802` |
| OpenTofu | `ghcr.io/iacstack/iacstack-runner-opentofu@sha256:e230d5958bc8e18cb689cb883f163a87f40e5053bfda6dd40e522a98efecf478` |
| Terraform | `ghcr.io/iacstack/iacstack-runner-terraform@sha256:0d536215e831dd7d7ba7b684add5006758009ac250bfd130a8b9785b41d47e6b` |
| Helm chart | `oci://ghcr.io/iacstack/charts/iacstack-controller` 0.6.0, `sha256:1f3c112ad847ec0453cc8984b59eae73bd7eb022fc855cf3add84d8c1d7cce04` |

The chart was pulled and checked by OCI digest. The official OpenTofu runner reported 1.13.11. The isolated Day 2 image added kubectl to that runner. The CLI was extracted from the published runner. The Terraform runner reported 1.17.2 with networking disabled. The Terraform execution exercise belongs to the earlier local candidate below.

## Final two-context exercise

**107 automated tests passed, 0 failed, 0 skipped and 0 cancelled.** TypeScript build, lint and packaging passed. The following checks are additional observations. Synthetic principals, temporary Kubernetes credentials, disposable ConfigMaps and provider-free previews were used in Kind. The two contexts had separate kubeconfigs. No AWS or EKS action was performed by this integration.

| Check | Result |
| --- | --- |
| Fleet and authority | 100 IaCStacks matched the CLI on cluster scope, name, namespace, state, reason and driftPending. The 20 warm reads had a 32 ms p95 on this host. Both contexts contained local-day2. No live cloud drift was induced. |
| Commands | An authorized OnDemand install returned Verified with nine steps, an observed claim and retained history. A forbidden override and cross-scope command were denied. Two concurrent reconciles returned 200 and 409, one accepted slot and Ready / NoChanges. Audit checks bound the actor, correlation and receipt UID. |
| Isolation and recovery | Live SelfSubjectReview rejected swapped credentials. SelfSubjectAccessReview distinguished operator and reviewer. A previously valid token was revoked and denied without fallback. A west reset, wrong CA and stalled connection left east readable. Timeout measured 5,508 ms. Recovery passed three rounds of six simultaneous calls. A separate local TLS pair exercised certificate expiry. |
| Retry race | Two responses with status 200 referred to request `5c182464-aecb-4ecf-9861-c39f79a40e40`. Readback followed Accepted, Running and Succeeded / NoChanges. Wrong and stale identities, extra overrides, absent confirmation, forbidden actions and replay were denied. |
| Browser retry | Cancel sent zero commands. Confirmation created request `068805c1-ac08-413d-9c17-27622ae0fc01`. RunSucceeded and the original failed request were both visible, including on a fresh mobile session. Both retries had new Workflow UIDs, sequence 2, API attempt 1 and Confirmed closure. CLI status lacked attempt. [Actual readback](media/v02/retry-official.png) |
| Managed review | The first fixture omitted the Workflow UID required for a digest and the controller returned InvalidExecutionContract. A fresh fixture supplied the UID and hashed the stored output bytes. The authorized reviewer verified the summary, digest, CHG field and Workflow UID. Requester received 403. No approval object was created in this run. |
| Browser evidence safety | A separate local TLS fixture proved escaping, 160-line truncation, denied scope, refused oversized stream, timeout and cancellation. Synthetic markers were absent from the checked UI, broker responses, console and audit. These checks do not certify arbitrary runner output. |
| Installed Scaffolder | Official worker 4.3.2 and a real SQLite queue on a clean host. Service, guest and unmapped identities were refused on the plugin HTTP route. Four tasks produced one three-file proposal matching the preview exactly. Outsider, invalid stamp and another task claiming the existing proposal failed as expected. Catalog, identities, permission policy and SCM transport were simulated. The [reproducible harness](../lab/queue.cjs) asserts a loopback listener. |
| Provider and GitOps | Rechecked [PR 9](https://github.com/iacstack/backstage-plugin-iacstack/pull/9) by public read. It remained closed without merge and the sole added blob matched the recorded SHA-256. Reused the original GitHub write and same-task idempotence evidence. No additional remote proposal. Argo CD independently synchronized [the authorized four-file snapshot](https://github.com/iacstack/backstage-plugin-iacstack/commit/7c777f2f48a09fd9738db461a6afd7ae9bb99383). Synced / Healthy and four Ready / NoChanges results. The Scaffolder queue test did not feed that snapshot. |

The older test host was missing the userInfo service. It now registers the lab service. The focused browser driver previously reloaded during guest authentication. It now retains the initial session. A preliminary queue test used the generic test server's wildcard listener despite a loopback setting. It was stopped. The revised harness explicitly binds to 127.0.0.1 before startup and asserts its address. Use only private, isolated hosts for these fixtures. The lab guest refresh 404 is followed by a test-only fallback. It does not verify corporate sign-in.

Both clusters, the locally extended Day 2 image, forwarding process, temporary keys, tokens and kubeconfigs were removed. The published images remain in the shared cache. See [reproduction steps](lab.md).

## Package integrity

Both clean-host distribution directories matched the local build byte for byte. The checked archives contained 17 frontend and 33 backend entries. The browser keyboard test passed on the installed component with 320 visible entries and one restricted entry. Verify the release's own SHA256SUMS when installing. These hashes describe the local qualification build.

```text
63d2da2f06d95e02cfce2a9ab7a3714be07a0c7d6708a0721e11b45b3e34e9ee  iacstack-backstage-plugin-iacstack-0.2.0.tgz
9c29a8b80788e45bae302f9b202efd13200624300f80a89085ddd1bef5679065  iacstack-backstage-plugin-iacstack-backend-0.2.0.tgz
```

Runtime npm audit reported no high or critical findings and eight moderate package entries. The advisory roots were [prismjs](https://github.com/advisories/GHSA-x7hr-w5r2-h6wg) and [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq). Affected parents were refractor, react-syntax-highlighter, @material-table/core, @backstage/core-components, @backstage/core-compat-api and @backstage/plugin-catalog-react. Keep untrusted output as plain text. Recheck the host lockfile, transitive upgrades and audit before promotion. The host dependency graph may differ.

## Review and distribution

Keep independent review of the exact plugin SHA separate from simulated workflow decisions. The [GitHub workflow](../.github/workflows/release.yml) verifies the controller release, source SHA, [registry digest](https://docs.docker.com/reference/cli/docker/buildx/imagetools/inspect/) and archive hashes. Only the official tag path can publish. It verifies main and the tag, downloads the draft assets and verifies their checksums before marking the release [Latest](https://cli.github.com/manual/gh_release_edit). No npm or directory publication is included.

Independent human approval and rejection, enterprise sign-in, protected merge in a deployed host and corporate upgrade and rollback require a separately authorized environment. GitLab and Enterprise transport tests do not establish live provider qualification. Bitbucket and Azure publication are unavailable. No production readiness or screen reader certification is claimed.

## Earlier development evidence

The [package source at 1f5c1eb](https://github.com/iacstack/backstage-plugin-iacstack/commit/1f5c1eba225086b953294dfec3d75d6e4047da5c) adds the browser regression to [048dcea](https://github.com/iacstack/backstage-plugin-iacstack/commit/048dcea06023b457144ac3fb731ef902310ba15d). Earlier checkpoints include [the initial integration](https://github.com/iacstack/backstage-plugin-iacstack/commit/d3f6a76) and [trace and replay checks](https://github.com/iacstack/backstage-plugin-iacstack/commit/7aa97f30a4c91a020a6bc57340b90570a8492d35). [Development PR](https://github.com/iacstack/backstage-plugin-iacstack/pull/8) · [CI](https://github.com/iacstack/backstage-plugin-iacstack/actions/workflows/validate.yml?query=branch%3Afeat%2Fbackstage-v0.2.0)

The initial isolated run used [controller af0d649836f501a9d2e931a20eec309da84dc689](https://github.com/iacstack/iac-stack-controller/tree/af0d649836f501a9d2e931a20eec309da84dc689) as the evidence pin. The isolated local Deployment used `localhost/iacstack-backstage-v1-v02@sha256:54bbaf50edb5198257aa6ec7670e195c6c2959279f741b8f4254274887838a56`. This locally built descriptor is specific to the experiment. [Comparison with controller qualification at ec20cee](https://github.com/iacstack/iac-stack-controller/compare/af0d649836f501a9d2e931a20eec309da84dc689...ec20cee51f28b1d1ff482939f8c433f3ed59cad6) shows eight files changed across two commits in documentation, Chart.yaml and installation acceptance. Controller, CLI and CRD sources were unchanged. That local image is no longer accepted.

**Earlier checkpoint of the same automated suite** · 107 passed, 0 failed, 0 skipped, 0 cancelled. Run `npm test` for the [test sources](../tests). TypeScript build, ESLint, Prettier and archive validation passed. Browser and Kind observations are separate from these 107 tests. They span successive builds, with targeted rechecks after edits. They are not a complete rerun on the final package.

| Area | Observation | Boundary |
| --- | --- | --- |
| Catalog and builder | 324 records, second page, search for item 319, inspect schema, filter Ansible, select two offerings, rename and bind, create and edit offerings, reopen Linux Web Server v1 and propose v2 | Browser on installed packages. Registry and Backstage users supplied by the lab |
| Simulation and consumption | One shared hostname, fixed disk hidden, three YAMLs, no submission button in simulation. Submitted three preview-matching files from a separate requester. Edited v2 preserved the v1 blob | Local Git and Scaffolder handler. Simulated task queue and provider transport |
| Final UI check | Reinstalled both archives. Reopened v1, simulated three manifests and inspected the removed v1 and added v2 lines. No task | Browser read and simulation after the comparison change |
| Keyboard and scale | An initial Edge run lost focus during paging. After correction, selected three items across pages and a filter, added them to a graph and removed one by keyboard. 320 accessible entries plus a hidden item. Up to 12 cards and 3,917 serialized bytes per page, one filtered record at 505 bytes. Zero definition reads before selection | [Component test](../lab/catalog-keyboard.mjs) with real search and fixture Git reads. Repeated on reinstalled archives. Search and serialization 8.27 ms cold and 0.33–0.87 ms warm in that four-call sample. Excludes transport and debounce |
| Scope and fleet | 305 suspended orders stacks and four payment stacks at capture time. My Squad showed four. All authorized included both namespaces. Five local samples had median 17/18/10 ms for switching, paging and filtering | Warm browser measurements on this machine, no service-level guarantee |
| Layout and navigation | Native Backstage host, light and dark themes, 420 px narrow layout, topology, step logs, review, retry and History | Browser locale en-US. Locale logic also unit-tested. No assistive technology certification |
| Reconciliation | One Argo CD synchronization of three files from the initial local proposal. The EC2 API was emulated by Moto. OpenTofu 1.13.11 applied the reviewed saved plan locally. Two Ansible 2.19.7 playbooks ran in dependency order | Genuine Kind, Argo Workflows, controller and local execution. No AWS account, EKS or cloud infrastructure |
| Outcome | payment-web-compute, payment-web-agents and payment-web-nginx reached Ready / Verified, attempt 0. Local HTTP endpoints returned `health: ok` and `metrics: ok` | Stack conditions and target readback checked separately |
| Managed decisions | Matching plan and CHG delivered approval. A separate Terraform 1.17.2 exercise delivered rejection with no apply claim and ended ExecutionBlocked. Invalid receipt, wrong plan and stale replay returned 409. Missing required CHG returned 400 | Automated interaction through the plugin using distinct lab principals. No human approval claim |
| Review integrity | One fixture produced 43 bytes and stored 42 after newline stripping. The portal refused review with 409. That gate remained pending until cleanup. A new fixture hashed the exact stored bytes and passed | Intentional failure preserved. No relaxation of the digest check |
| Retry | Altered attempt rejected with 409. Two concurrent valid calls returned 200 with one immutable request UID. Browser cancel issued zero commands. Confirmation issued one. Both retries succeeded with distinct new Workflow UIDs, sequence 2, attempt 1 and Confirmed closure | The CLI matched UID, sequence, closure and eligibility. Attempt came from the API. An initial test incorrectly expected NoChanges for OnDemand. Corrected readback observed RunSucceeded without replay |
| Resilience | Real Kubernetes user mapping and RBAC. Swapped identity Forbidden, wrong CA, refused connection and a slow endpoint Unavailable at about 5.5 s. Healthy scope stayed Connected. Three concurrent reads after recovery saw 305 orders stacks | One dedicated Kind with multiple namespaces and fault injection on a second endpoint. The [previous two-context exercise](development-checks.md) is historical |
| GitHub | [Sandbox PR 9](https://github.com/iacstack/backstage-plugin-iacstack/pull/9) added only `offerings/backstage-v02-lab/v1.yaml`. Exact replay returned the same URL. Closed without merge, temporary ref removed, base unchanged | Installed official publisher, existing authorized GitHub lab branch. No live merge or automated approval |
| Other SCM | GitHub Enterprise and GitLab official actions tested with intercepted traffic. Merge correlation, denial, missing identity, redirection of links, collision, rate limit, changed base, lost response and unexpected diff are covered across the provider tests | No live GitLab or Enterprise target. Bitbucket and Azure publication remain unavailable |
| Trace and evidence | Verified receipt, pinned manifest, review and sync checks, hidden or stale references, scoped lifecycle and structured plan or policy contracts | Controlled responses. The lab synchronized Git through Argo CD independently. No live end-to-end merged-PR attribution claim |

### Evidence identifiers

These local Git IDs are reproducibility records. The repositories were private disposable fixtures without remotes.

| Observation | Identifier |
| --- | --- |
| Initial base and source | `401569e13643ce10b3577002be96923508986fba` and `8db544a4aa62d15addd918a4c7b57084d139f7e0` |
| Initial version proposal and synchronized request | `3623062c1eaa52188f9539dedb3774437c41fabc` and `71fa5f5582393e34680841c47a7f88be738b0bd1` |
| After source restrictions, base and source | `96b2e2b4f8fd64c2b0892a9f0c426c38d49e235e` and `0ce214c8ec56b88eafae4b19ba679045ae7cefe2` |
| Rechecked design and consumption | `0f69398fe48420fe1ed100e5c39c5f6d752084da` and `d1fba0682d5459233f246270e021d147b34fdb42`, no additional apply |
| Reviewed bytes, SHA-256 | `b45532d8c70453f56b5366bea95521893f43d37fa931ea833db95b743ba051c3` |
| Concurrent and interactive retry request UIDs | `8761a1ec-144f-4cbd-8b42-21088bc54567` and `7cec2b06-a8a3-40bd-a60a-98fc07009853` |
| GitHub sandbox base and head | `fb0aeeae07c927a66f3c948d83dcf71e348a285d` and `93d047d3936d2a3e6ae1190106f6910351a534e6` |
| GitHub sandbox file, SHA-256 | `a35adb3fab4e9e1a1a8377129b46f578e85265a4d012418dbef3baf0865de5c2` |

[Catalog](media/v02/catalog.png) · [Designer](media/v02/designer.png) · [Simulation](media/v02/simulation.png) · [Version comparison](media/v02/version.png) · [Requester](media/v02/request.png) · [YAML](media/v02/preview.png) · [Fleet](media/v02/fleet.png) · [Topology](media/v02/topology.png) · [Execution](media/v02/execution.png) · [Governance](media/v02/governance.png) · [Retry](media/v02/retry.png) · [History](media/v02/history.png) · [Dark](media/v02/dark.png) · [Mobile](media/v02/mobile.png) · [Mobile review](media/v02/review-mobile.png)

The lab used one dedicated Kind node capped at 2.5 CPUs and 3,850 MiB. The node, three task-specific local image tags, temporary credentials and forwarding session were removed. Raw plans, tokens, kubeconfigs, logs and private state are excluded.
