# Install in an existing Backstage app

**[v0.5.0 beta](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.5.0)** · [Install both packages](#install-the-github-archives) · [Migrate a host](backstage-050.md#host-upgrade-rehearsal) · [Português](pt-BR.md). Use an isolated host for evaluation, not production. See the [tested scope](release-0.5.0.md#validation-scope) before choosing a [Controller profile](controller-profiles.md).

## Earlier releases

**Plugin v0.4.0.** Read the [release notes](release-0.4.0.md) and [request journal setup](requests.md). Verify host peer compatibility and audit the resolved router before installation. Backstage frontend-defaults 0.5.9 requires React Router DOM 6, while [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) requires React Router 7.18.3 or later. Do not override peer checks or ship a vulnerable host.

**Plugin v0.3.0.** Start with a matching package pair in an isolated host. The frontend uses Backstage navigation hooks. Audit the host router separately. Review the [release scope](release-0.3.0.md) and [central catalog migration](central-catalog.md#migration). For native composition use [Controller v0.8.5 and verified pins](golden-path-085.md) with the [native runtime matrix](design/catalog-v1alpha3.md). The v0.6.0 image below is only for the legacy lane.

**Plugin v0.2.0.** Requires controller v0.6.0, matching CRDs, a pinned image, a compatible runner and an existing Backstage host using the new frontend and backend systems. Start in an isolated portal with the build instructions below. See the [qualification limits](release-0.2.0.md). The entity extension uses the Catalog React alpha entry point.

## Controller and runner

The following pins apply to the legacy runtime only.

Use [controller v0.6.0](https://github.com/iacstack/iac-stack-controller/releases/tag/v0.6.0), commit `ec20cee51f28b1d1ff482939f8c433f3ed59cad6`. Follow its upgrade guide for all seven CRDs. Configure the controller Helm release to use the verified registry digest. The observed Deployment container image must exactly match the backend setting, including the repository. A tag, a different local build, a mirror path or a partial rollout will not authorize operations. Do not relax this check to enable unqualified runtimes.

```sh
export IACSTACK_CONTROLLER_IMAGE='ghcr.io/iacstack/iacstack-controller@sha256:d0845b7e6b74953954b714611e6e289a2362ce2a56c3a8525283ac49687cc802'
```

Pin the runner in each trusted WorkflowTemplate and verify its provenance and execution contract. The broker checks the controller Deployment, registered target, capabilities and submitted request. It cannot attest to a runner binary using the version label alone. Use [the tested image references](release-0.2.0.md#official-artifacts). The execution and evidence integration in this plugin uses Argo Workflows.

## Install the GitHub archives

Use a disposable copy of a Backstage host with the new frontend and backend systems. Keep writes and maintenance disabled. If upgrading, **stop the old processes and back up the journal before migration**. Check [host dependencies](backstage-050.md#host-navigation-and-compatibility) and [migration steps](requests.md#host-migration) first.

From the Backstage root in one Linux or WSL shell, use GitHub CLI, GNU coreutils and the host’s Yarn. Download the [published pair](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.5.0) into a fresh directory:

```sh
plugins="$(mktemp -d)"
gh release download v0.5.0 --repo iacstack/backstage-plugin-iacstack --dir "$plugins"
(cd "$plugins" && sha256sum --strict -c SHA256SUMS)
```

Stop on any error. Expect **two OK results**, one for each v0.5.0 archive. In the same terminal, install the frontend in the app and the backend in the server. Do not mix versions.

```sh
yarn --cwd packages/app add "@iacstack/backstage-plugin-iacstack@file:$plugins/iacstack-backstage-plugin-iacstack-0.5.0.tgz"
yarn --cwd packages/backend add "@iacstack/backstage-plugin-iacstack-backend@file:$plugins/iacstack-backstage-plugin-iacstack-backend-0.5.0.tgz"
```

[Register the plugins](#register-the-plugins) and [check the host](backstage-050.md#host-upgrade-rehearsal). Keep the archives in a durable private directory if the build needs them later. Do not commit temporary paths to a shared lockfile. For the previous release only, use the [v0.4.0 instructions](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.4.0/docs/install.md). Keep the previous host build and configuration for rollback. Existing proposals and requests remain under their owners’ control.

## Alternative build from the reviewed checkout

```sh
npm ci --ignore-scripts
npm run build
npm run lint
npm test
npm pack --workspaces
```

These commands build the checked-out source, not a verified copy of the release archives. Use matching versions and check the [host compatibility matrix and routing guide](backstage-050.md#host-navigation-and-compatibility). Use React and React DOM from the host. Installing this plugin does not patch the host. Verify all router copies against [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) and test entity navigation, query parameters and browser history in the target app.

## Register the plugins

Register the default frontend export once. If your app discovers installed plugins automatically, verify the page is already present before adding it explicitly. Keep the existing Catalog and Scaffolder features.

```tsx
import iacstack from '@iacstack/backstage-plugin-iacstack';
// Include iacstack in the existing createApp({ features: [...] }) array.
```

The page route is `/iacstack`. A custom sidebar should link that path. The `entity-content:iacstack` extension mounts under `/infrastructure` on systems, components, domains and groups. An entity ref narrows the authorized namespace list. Configure one service boundary per namespace for entity-level isolation.

In the existing backend entry point, keep Auth, Catalog, Scaffolder and Permission backends and add these registrations before start.

```ts
backend.add(import('@iacstack/backstage-plugin-iacstack-backend'));
backend.add(import('@iacstack/backstage-plugin-iacstack-backend/scaffolder'));
```

Merge [the example overlay](../examples/app-config.yaml) into **backend-only** configuration. Set the module revision to an approved commit. Use mounted, rotated bearer-token and CA files readable only by the backend process. Never expose the overlay through frontend visibility annotations. HTTPS endpoints are origins without paths or redirects. The backend uses API discovery, the named Deployment, read-back of the effective identity and explicit administrator grants. No kubeconfig or cloud credential goes into the browser.

## Authorization

1. Use a verified sign-in resolver. Enable the permission framework and configure a real policy. An absent enable flag, unknown subject, guest principal, service actor on the HTTP route, non-ALLOW decision or unmapped target fails closed. Do not use the lab's mock services in your app. Deny untrusted Catalog writers, template registration and generic SCM actions capable of bypassing the approved flow.
2. The backend exports the basic permissions listed below. Match their names in your permission policy. A framework allow alone cannot grant namespace or target access. Grant each canonical user a distinct, low-privilege Kubernetes subject with a short-lived token. Verify the exact username using SelfSubjectReview. The sample uses one service account per person and cluster. This is a trusted broker mapping. Kubernetes audit attribution requires retaining that mapping. Never distribute the service account tokens to end users.
3. Partition teams by namespace. A fleet reader can list the entire mapped namespace. Team, service labels, ownership and Catalog refs are presentation context. The endpoint serves only configured cluster/namespace pairs. K8s `create` does not constrain embedded references. The broker checks stack name, workflow alias and allowed values. Where direct Kubernetes access also exists, enforce isolated targets or a separately tested admission policy. A pre-seeded slot can execute current defaults, so keep that stack and its defaults under protected Git review.
4. Inspect [the lab RBAC](../lab/access.sh) and create only the roles each principal needs. Never grant the plugin stack mutation, Workflow mutation, Secrets, state, impersonation or cluster-admin. Use a separate approval group. Configuration rejects a canonical user with `decide` plus any of `design`, `consume`, `template`, `run`, `reconcile` or `retry`, even in different scopes. An author cannot also consume or run the legacy template. Give operators a distinct group and assign their command verbs explicitly. A design or consume grant does not imply an operator grant. Enforce organizational separation across aliases, accounts and namespaces in the identity provider and permission policy.
5. Set `deployment.version` and every operation target's `authorizedRunner` to `v0.6.0`. Set `deployment.image` to the exact qualified digest reference. Verify rollout, API discovery, identity, claim protocol, generation, alias and capabilities before granting actions. Protect image and template integrity with admission and remove grants before changes. Keep local builds and demonstration credentials out of this configuration.

| Permission suffix after `iacstack.` | Effective access |
| --- | --- |
| fleet, detail, topology | list and get IaCStacks in the scoped namespace. Topology omits unresolved names |
| execution, history | get Workflow, list retained Workflows for history in a configured workflow namespace |
| requests | list RunRequests, get named reconcile slot. Decision listing additionally requires review and list approvals |
| logs | execution plus list/get Pods and get pods/log. Explicit list of publishable template names |
| artifact, review | execution plus Workflow read and Argo Server in client auth mode, trusted TLS and approved output names |
| reconcile | detail plus get and patch the existing same-name slot using resourceNames |
| run | detail and requests plus get/create RunRequests. Require target inventory for every overridable input |
| retry | [Manual retry](retry.md). Detail, execution, requests, per-target runner attestation, get stack and get/create IaCStackRetryRequests. Keep separate from decide |
| decide | detail, execution, artifact, review and get/create approvals. Human sign-in and fresh review required |
| template | authorized template and environment, collision reads and a scoped SCM integration |
| design | [Catalog author](catalog.md), approved registry or legacy types and destination, reviewed Git publishing path |
| consume | [Catalog requester](catalog.md), approved Git commit, allowed fields, stack collision reads and GitOps proposal |

All interactive users also need fleet. Runtime diagnostics require get on the named controller Deployment. Kubernetes self-review APIs and discovery must be available. Never bind a privileged account as fallback.

## Catalog and GitOps

Follow the [versioned offering guide](catalog.md) for new destinations. Existing destinations can still use their earlier allowlists. For those Golden Paths also register [golden.yaml](../examples/golden.yaml), add the [scope fragment](../examples/golden-config.yaml) and follow the [publication procedure](golden-paths.md#author-review-and-publish). Keep author and requester identities separate. The selected SCM integration needs read access to each explicitly approved definition.

For the older individual and environment templates, register [instance.yaml](../examples/instance.yaml) and [environment.yaml](../examples/environment.yaml) as trusted Catalog locations in the default namespace. Copy the selected files under examples in the backend working directory. Register only the templates required by that destination.

```yaml
catalog:
  locations:
    - {type: file, target: ./examples/golden.yaml, rules: [{allow: [Template]}]}
    - {type: file, target: ./examples/instance.yaml, rules: [{allow: [Template]}]}
    - {type: file, target: ./examples/environment.yaml, rules: [{allow: [Template]}]}
```

Configure the [Backstage SCM integration and trusted publisher](scm.md) for the approved host with repository-limited contents and PR or MR permissions. Require branch protection, review and directory ownership. Deny bypass and auto-merge for the bot. Bind each user and environment to one destination. The legacy form accepts service name, environment and size. The action checks the authenticated initiator, trusted template ref, scope and collisions. It writes JSON Kubernetes manifests under `infra/<cluster>/<namespace>/` on a new deterministic branch. A pre-existing branch, path or stack stops the action. Inspect existing refs and review requests after uncertain delivery. Record the returned review link, expected stacks and task ID. For durable changes use normal Git review.

For the legacy templates, pre-register each workflow alias and corresponding modules under `modules/{network,ec2,database,ansible}`. Supply explicit input mappings and a separate, authorized output exchange in your workflows as needed. No output passes implicitly across a dependency. Configure CD for reviewed commits only. Tasks, PRs, sync, controller acceptance and infrastructure outcomes are separate events. No SCM polling or automatic rollback is implied.

## Operations and retention

The internal API is rooted at `/api/iacstack/v1`. GET `fleet` aggregates up to four scopes concurrently, ten Kubernetes pages of 100 objects per list. Detail routes are `/<cluster>/<namespace>/<stack>/<uid>/{status,history,requests,steps,logs,artifact,review,trace,policy,retry}`. Evidence uses the bound Workflow UID, node ID and an approved artifact name. No user-supplied hosts, Pod paths or commands. The UI paginates observed rows, polls visible pages every 20 seconds and marks truncated or unavailable scopes. No operational database or shared response cache.

POST `commands` accepts strict run, reconcile, decide or [manual retry](retry.md) envelopes and requires a fresh snapshot plus a JSON request with the confirmation header. A successful response is submission only. A slot patch tests UID, resourceVersion, target UID and sequence. Never blindly advance a slot after a timeout. A run uses a stable user-scoped UUID key, exact revision including empty, generation and UID, and an immutable spec comparison. Deduplication lasts only while records are retained. Choose a new key only for a new operation. Refresh on conflict. Check Requests and Execution before any further action.

Mount Backstage's core auditor in the backend. Enable collection of high-severity `stack-command` events and protect access to the sink. The event records the authenticated Backstage actor, target, stack UID, action and correlation ID returned in `X-Request-Id`. A verified Kubernetes username is recorded only after SelfSubjectReview succeeds. Successful submissions include the request or slot UID. Denials have a bounded error code. Do not log request bodies, bearer headers, plan contents, approval fields, query strings or upstream errors in host middleware. A failure to record the result after a write returns an unknown outcome. Inspect the existing record before recovery. Requests rejected before the command handler, including authentication failures, need host auditing.

When a managed integration requires preview integrity, the portal verifies the unmodified artifact against the envelope and the gate before showing any text. A mismatch, wrong byte count, wrong media type or workflow UID prevents a decision. Approval includes the producer digest. The saved plan ID stays independent.

Managed review resolves the exact pending Suspend node and global envelope, compares the execution, plan ID, deadline, required fields, Workflow UID and reviewed bytes again, and uses the CLI's deterministic approval name. Reviewers confirm the plan ID. Rejection needs no CHG. The workflow still owns saved-plan integrity, technical authorization, claim and apply. Native suspension and Deny have no bypass. Require strong human authentication, block automation accounts and restrict programmatic token issuance. The portal cannot independently prove a person read the plan.

Logs are capped at 160 lines and 48 KiB, published text artifacts at 256 KiB. The UI flags truncated logs. A larger artifact is refused in full with HTTP 413. Each upstream HTTPS request has a 5.5 s deadline. Closing an evidence panel cancels its read and clears the previous text. No HTML execution. Only designate sanitized outputs and log templates. Marker checks are defense in depth, never a general secret scanner. The runner must sanitize before publication, including secrets spanning lines, unmarked values, private URLs, encoded data and state. Keep raw logs and state outside this channel. Keep immutable private artifacts beyond the approval TTL. History joins current status, retained Workflow UIDs, RunRequests and visible decisions. Deleted, compressed or offloaded nodes may be unavailable. A prior executor success does not prove infrastructure convergence. For uninstall remove registrations, grants, mounted credentials and packages. Do not delete CRs or change state bindings.
## Views, provenance and optional evidence

Set `groups` per scope to canonical Backstage group refs from authenticated ownership. My Squad filters the already authorized set. Missing membership never grants access. Expand a cluster to inspect partial namespace failures. The browser uses the document's UI language and local time zone, with English fallback. Set the document language when changing locales. History keeps zero-based attempts distinct from sequence and unavailable fields.

Grant `provenance: true` to selected users with detail and requests access. The backend may then expose links relative to the trusted SCM and these scope settings. Example identifiers are fictitious.

```yaml
links:
  workflow: https://workflows.example.org
  gitops: https://cd.example.org
  receipts:
    - uid: 28bb5c37-e1aa-49b8-bdad-f0e2bd382bcc
      name: payment-web-compute
      generation: 1
      revision: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
      review: {number: 42, head: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb, task: approved-task-42}
      sync: {namespace: argocd, application: payment}
```

Only import reviewed receipts from a protected host process. Use the exact merged revision for the manifest, the original proposal's head and task ID for review, and the actual Stack UID and generation. A sole matching receipt, immutable Git file and the live manifest must agree. PR/MR attribution requires verification by the provider. The task link uses the corresponding task marker and relies on Scaffolder's own access controls. Task existence and enterprise user permissions are not independently queried. Require trusted receipt issuance and align per-user SCM visibility with these grants. Missing, conflicting, denied or rewritten evidence can suppress individual links. Keep a missing link unknown.

The optional workflow link requires execution access to the bound Workflow. The optional GitOps link requires user-level get on the **named** Argo CD Application and exact source, destination, revision and synchronized resource checks. Configure an application in the same cluster and use canonical HTTPS URLs. Leave these integrations unset if unsupported. No data is persisted by the plugin.

To show structured results, explicitly allow a sanitized artifact in `artifacts` and configure its name under `reports.plan` or `reports.policy`. A trusted producer must emit a bounded JSON object with `version: v1`, `kind`, `stackUID` and `workflowUID`. Plan reports require counts for `add`, `change`, `replace` and `destroy`. Policy requires the matching decision and at most 48 rules with an ID and severity. See the [exact contract](../plugins/backend/src/evidence.ts). These optional host artifacts do not authorize an operation. Text logs, absent rules and unknown policy outcomes cannot prove evaluation or approval origin.
