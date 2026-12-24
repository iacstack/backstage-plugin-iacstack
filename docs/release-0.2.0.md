# v0.2.0 development qualification

**Unreleased.** This record covers a local development candidate. The controller must be released at v0.6.0 and the exact runtime must pass qualification before promotion. [v0.1.0](release-0.1.0.md) remains the published version.

## What was run

The [package source at 1f5c1eb](https://github.com/iacstack/backstage-plugin-iacstack/commit/1f5c1eba225086b953294dfec3d75d6e4047da5c) adds the browser regression to [048dcea](https://github.com/iacstack/backstage-plugin-iacstack/commit/048dcea06023b457144ac3fb731ef902310ba15d). Earlier checkpoints include [the initial integration](https://github.com/iacstack/backstage-plugin-iacstack/commit/d3f6a76) and [trace and replay checks](https://github.com/iacstack/backstage-plugin-iacstack/commit/7aa97f30a4c91a020a6bc57340b90570a8492d35). [Development PR](https://github.com/iacstack/backstage-plugin-iacstack/pull/8) · [CI](https://github.com/iacstack/backstage-plugin-iacstack/actions/workflows/validate.yml?query=branch%3Afeat%2Fbackstage-v0.2.0)

Use [controller af0d649836f501a9d2e931a20eec309da84dc689](https://github.com/iacstack/iac-stack-controller/tree/af0d649836f501a9d2e931a20eec309da84dc689) as the evidence pin. The isolated local Deployment used `localhost/iacstack-backstage-v1-v02@sha256:54bbaf50edb5198257aa6ec7670e195c6c2959279f741b8f4254274887838a56`. This locally built descriptor is specific to the experiment. [Comparison with controller qualification at ec20cee](https://github.com/iacstack/iac-stack-controller/compare/af0d649836f501a9d2e931a20eec309da84dc689...ec20cee51f28b1d1ff482939f8c433f3ed59cad6) shows eight files changed across two commits in documentation, Chart.yaml and installation acceptance. Controller, CLI and CRD sources were unchanged. Other image references cannot enable operations. The configuration label v0.6.0 alone cannot enable them.

**Automated suite** · 107 passed, 0 failed, 0 skipped, 0 cancelled. Run `npm test` for the [test sources](../tests). TypeScript build, ESLint, Prettier and archive validation passed. Browser and Kind observations are separate from these 107 tests. They span successive builds, with targeted rechecks after edits. They are not a complete rerun on the final package.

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

## Package and dependency review

Node 24.24.0. Installed local tarballs in a fresh Backstage test host outside the monorepo with `--ignore-scripts --legacy-peer-deps`. Reinstalled updates in that host and compared both installed dist directories with the local build. The final keyboard change also passed 15 focused catalog and view tests, counted within the 107. See [installation](install.md). Test utilities supplied the user, permission decisions and queue. This does not establish enterprise identity, production queue behavior or a rolling upgrade. Both archives were checked for Apache-2.0 licensing, notices, expected files and checksums. These are local checksums only.

```text
63d2da2f06d95e02cfce2a9ab7a3714be07a0c7d6708a0721e11b45b3e34e9ee  iacstack-backstage-plugin-iacstack-0.2.0.tgz
b97ec8587667b310ac2e38742fb11a0805d886119601bd882a1a6eb7406d1496  iacstack-backstage-plugin-iacstack-backend-0.2.0.tgz
```

Runtime npm audit reported no high or critical findings and eight moderate package entries. The advisory roots were [prismjs](https://github.com/advisories/GHSA-x7hr-w5r2-h6wg) and [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq). Affected parents were refractor, react-syntax-highlighter, @material-table/core, @backstage/core-components, @backstage/core-compat-api and @backstage/plugin-catalog-react. Keep untrusted output as plain text. Recheck the host lockfile, transitive upgrades and audit before promotion. The host dependency graph may differ.

## Promotion checklist

1. Verify publication of controller v0.6.0. Compare controller, image provenance, matching CRDs, runner and CLI against the tested SHA. Review the explicit digest and source pins in backend, examples and lab. The workflow compares the published tag commit and the digest from [Docker Buildx image inspection](https://docs.docker.com/reference/cli/docker/buildx/imagetools/inspect/) with the reviewed backend constants. No production mapping is enabled here.
2. Recheck changed paths and the final package combination. Run the [isolated two-context lab](lab.md), operations including reconcile, OnDemand, drift, managed decisions, uncertainty, retry and readback. Confirm retention, capability and authorization semantics. Include the controller's own retry and failure matrix. Do not claim absent CLI fields or deleted history.
3. Validate the real sign-in resolver, host Scaffolder queue, independent authors, requesters and human reviewers, protected merge checks and restricted links. Verify upgrade and rollback in an existing portal. Require authorized provider sandboxes before claiming additional provider qualification.
4. Require clean CI and reviewed changes. Rehearse packaging on the test ref only after controller qualification. Publish via [the GitHub workflow](../.github/workflows/release.yml) after merge, confirming main, tag, archive hashes and downloaded draft assets. Never reuse these development checksums for a different build. npm and the Backstage directory require separate approval.
