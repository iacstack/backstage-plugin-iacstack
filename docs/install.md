# Install in an existing Backstage app

Use an isolated development portal first. See the [current development matrix](development-checks.md) and [earlier qualification](qualification.md). This workspace targets the new frontend and backend systems. The entity blueprint comes from the Catalog React alpha entry point. Match the package versions before upgrading that dependency.

## Install the GitHub archives

Use the [v0.1.0 release](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.1.0). Download both .tgz files and SHA256SUMS into a clean directory and check them before installation.

```sh
gh release download v0.1.0 --repo iacstack/backstage-plugin-iacstack --dir /tmp/plugins
(cd /tmp/plugins && sha256sum --strict -c SHA256SUMS)
```

Follow [the version and deployment limits](release-0.1.0.md) before registering the plugins. Keep the previous host build and configuration for rollback. Remove both plugin registrations, the module and grants to disable this version. Existing Git proposals and Kubernetes requests remain under their owners' control.

## Alternative build from the reviewed checkout

```sh
npm ci --ignore-scripts
npm run build
npm run lint
npm test
npm pack --workspaces
```

The two archives are named `iacstack-backstage-plugin-iacstack-0.1.0.tgz` and `iacstack-backstage-plugin-iacstack-backend-0.1.0.tgz`. Copy them into a private local folder accessible to the app's package manager. In the example below replace /tmp/plugins with the absolute path. Install React 18, React DOM 18 and React Router 6 as supplied by the app.

```sh
yarn --cwd packages/app add file:/tmp/plugins/iacstack-backstage-plugin-iacstack-0.1.0.tgz
yarn --cwd packages/backend add file:/tmp/plugins/iacstack-backstage-plugin-iacstack-backend-0.1.0.tgz
```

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
5. The deployment check supports the release tag and optional matching published digest, all replicas ready on the observed generation, and all four discovered resources. Pin image integrity through cluster admission. A target's `authorizedRunner: v0.5.0` is a platform attestation that the alias uses the compatible runner, technical authorization and Workflow UID claim. The plugin cannot discover the contents of arbitrary images. Remove the attestation before changing a template or authorization contract. New versions default to unavailable.

| Permission suffix after `iacstack.` | Effective access |
| --- | --- |
| fleet, detail, topology | list and get IaCStacks in the scoped namespace. Topology omits unresolved names |
| execution, history | get Workflow, list retained Workflows for history in a configured workflow namespace |
| requests | list RunRequests, get named reconcile slot. Decision listing additionally requires review and list approvals |
| logs | execution plus list/get Pods and get pods/log. Explicit list of publishable template names |
| artifact, review | execution plus Workflow read and Argo Server in client auth mode, trusted TLS and approved output names |
| reconcile | detail plus get and patch the existing same-name slot using resourceNames |
| run | detail and requests plus get/create RunRequests. Require target inventory for every overridable input |
| retry | [Development only](retry.md). Detail, execution, requests, per-target runner attestation, get stack and get/create IaCStackRetryRequests. Keep separate from decide |
| decide | detail, execution, artifact, review and get/create approvals. Human sign-in and fresh review required |
| template | authorized template and environment, collision reads and a scoped SCM integration |
| design | [Golden Path author](golden-paths.md), allowed types and destination, reviewed Git publishing path |
| consume | [Golden Path requester](golden-paths.md), approved Git commit, allowed fields, stack collision reads and GitOps proposal |

All interactive users also need fleet. Runtime diagnostics require get on the named controller Deployment. Kubernetes self-review APIs and discovery must be available. Never bind a privileged account as fallback.

## Catalog and GitOps

For Golden Paths also register [golden.yaml](../examples/golden.yaml), add the [scope fragment](../examples/golden-config.yaml) and follow the [publication procedure](golden-paths.md#author-review-and-publish). Keep author and requester identities separate. The selected SCM integration needs read access to each explicitly approved definition. Golden Path proposals use the same released v0.5.0 profile as legacy templates. The controller development profile is limited to retry until the joint compatibility check.

Register [instance.yaml](../examples/instance.yaml) and [environment.yaml](../examples/environment.yaml) as trusted Catalog locations in the default namespace. Example after copying both files to the backend working directory under examples:

```yaml
catalog:
  locations:
    - {type: file, target: ./examples/instance.yaml, rules: [{allow: [Template]}]}
    - {type: file, target: ./examples/environment.yaml, rules: [{allow: [Template]}]}
```

Configure the [Backstage SCM integration and trusted publisher](scm.md) for the approved host with repository-limited contents and PR or MR permissions. Require branch protection, review and directory ownership. Deny bypass and auto-merge for the bot. Bind each user and environment to one destination. The form accepts service name, environment and size. The action checks the authenticated initiator, trusted template ref, scope and collisions. It writes JSON Kubernetes manifests under `infra/<cluster>/<namespace>/` on a new deterministic branch. A pre-existing branch, path or stack stops the action. Inspect existing refs and review requests after uncertain delivery. Record the returned review link, expected stacks and task ID. For durable changes use normal Git review.

Pre-register each workflow alias and corresponding modules under `modules/{network,ec2,database,ansible}`. Supply explicit input mappings and a separate, authorized output exchange in your workflows as needed. No output passes implicitly across a dependency. Configure CD for reviewed commits only. Tasks, PRs, sync, controller acceptance and infrastructure outcomes are separate events. No SCM polling or automatic rollback is implied.

## Operations and retention

The internal API is rooted at `/api/iacstack/v1`. GET `fleet` aggregates up to four scopes concurrently, ten Kubernetes pages of 100 objects per list. Detail routes are `/<cluster>/<namespace>/<stack>/<uid>/{status,history,requests,steps,logs,artifact,review}`. Evidence uses the bound Workflow UID, node ID and an approved artifact name. No user-supplied hosts, Pod paths or commands. The UI paginates observed rows, polls visible pages every 20 seconds and marks truncated or unavailable scopes. No operational database or shared response cache.

POST `commands` accepts strict run, reconcile, decide or [preview-only retry](retry.md) envelopes and requires a fresh snapshot plus a JSON request with the confirmation header. A successful response is submission only. A slot patch tests UID, resourceVersion, target UID and sequence. Never blindly advance a slot after a timeout. A run uses a stable user-scoped UUID key, exact revision including empty, generation and UID, and an immutable spec comparison. Deduplication lasts only while records are retained. Choose a new key only for a new operation. Refresh on conflict. Check Requests and Execution before any further action.

Mount Backstage's core auditor in the backend. Enable collection of high-severity `stack-command` events and protect access to the sink. The event records the authenticated Backstage actor, target, stack UID, action and correlation ID returned in `X-Request-Id`. A verified Kubernetes username is recorded only after SelfSubjectReview succeeds. Successful submissions include the request or slot UID. Denials have a bounded error code. Do not log request bodies, bearer headers, plan contents, approval fields, query strings or upstream errors in host middleware. A failure to record the result after a write returns an unknown outcome. Inspect the existing record before recovery. Requests rejected before the command handler, including authentication failures, need host auditing.

Managed review resolves the exact pending Suspend node and global envelope, compares the execution, plan ID, deadline, required fields, Workflow UID and reviewed bytes again, and uses the CLI's deterministic approval name. Reviewers confirm the plan ID. Rejection needs no CHG. The workflow still owns saved-plan integrity, technical authorization, claim and apply. Native suspension and Deny have no bypass. Require strong human authentication, block automation accounts and restrict programmatic token issuance. The portal cannot independently prove a person read the plan.

Logs are capped at 160 lines and 48 KiB, published text artifacts at 256 KiB. The UI flags truncated logs. A larger artifact is refused in full with HTTP 413. Each upstream HTTPS request has a 5.5 s deadline. Closing an evidence panel cancels its read and clears the previous text. No HTML execution. Only designate sanitized outputs and log templates. Marker checks are defense in depth, never a general secret scanner. The runner must sanitize before publication, including secrets spanning lines, unmarked values, private URLs, encoded data and state. Keep raw logs and state outside this channel. Keep immutable private artifacts beyond the approval TTL. History joins current status, retained Workflow UIDs, RunRequests and visible decisions. Deleted, compressed or offloaded nodes may be unavailable. A prior executor success does not prove infrastructure convergence. For uninstall remove registrations, grants, mounted credentials and packages. Do not delete CRs or change state bindings.
