# Reviewed Git publishing

Use the [Backstage action modules](https://backstage.io/docs/features/software-templates/builtin-actions/) through the trusted [IaC Stack module](../plugins/backend/src/scaffolder.ts). Register the module once in the Scaffolder backend. Its public action IDs are `iacstack:propose` and `iacstack:golden`. Confirm both in the host at `/create/actions`. The module constructs the selected official handler lazily or invokes a trusted factory registered at startup. The portal does not need globally registered provider actions. Granting generic publish, fetch or branch actions to requesters could bypass the policy. Review [Scaffolder authorization](https://backstage.io/docs/features/software-templates/authorizing-scaffolder-template-details/) and restrict template ingestion, editing and execution.

For a tracked consumption destination the platform can instead [bind an existing authorized Scaffolder template](scaffolder-flows.md). The provider matrix below describes the IaC Stack integrations. It does not constrain the provider used inside a compatible host workflow.

## Provider matrix

| Administrator setting | Official module and action examined | Capability and evidence |
| --- | --- | --- |
| `github` | `@backstage/plugin-scaffolder-backend-module-github` 0.10.5 · `publish:github:pull-request` | Existing repository. GitHub.com and Enterprise API shapes tested with local transports. GitHub.com also passed a [live pinned read and review-only PR](https://github.com/iacstack/backstage-plugin-iacstack/pull/6) in the dedicated lab. Enterprise remains simulated. |
| `gitlab` | `@backstage/plugin-scaffolder-backend-module-gitlab` 0.12.5 · `publish:gitlab:merge-request` | Existing repository, one group and one project slug. Local transport for GitLab API v4. No nested groups or custom subpaths. |
| `registered` | A host-supplied v1 writer and independent v1 reader | The host owns the transport and credentials. Tested with a local contract fixture only. Each implementation needs its own review. |
| `bitbucketCloud` | `@backstage/plugin-scaffolder-backend-module-bitbucket-cloud` 0.3.14 · `publish:bitbucketCloud:pull-request` | Disabled. If the source exists the action can skip the file copy and commit and proceed to PR creation. |
| `bitbucketServer` | `@backstage/plugin-scaffolder-backend-module-bitbucket-server` 0.2.29 · `publish:bitbucketServer:pull-request` | Disabled for the same existing-branch race. A preflight lookup alone cannot close it. |
| `azure` | `@backstage/plugin-scaffolder-backend-module-azure` 0.2.29 · `publish:azure` | Disabled. The module examined registers repository publication without the required existing-repository PR operation. |

The GitHub and GitLab bindings use optional, pinned peers. Audited with `@backstage/integration` 2.4.0 and `@backstage/plugin-scaffolder-node` 2.0.0. Requalify the SDK hooks and action checkpoints before changing pins. An unavailable provider disables Golden Path submission and hides legacy links. A missing integration or invalid token fails the task. Never fall back to a direct push.

## Migrating a host to 0.5.0

[Choose one route per tracked Git destination](scaffolder-flows.md#configure-the-catalog). The install table and repository checks below apply to the integration route. An authorized template uses its own host actions. It can also target GitHub or GitLab. Keep any peers and readers required for sources or older proofs. Past live provider checks in the matrix are historical. See the [current validation limits](release-0.5.0.md#evidence-and-gaps).

Keep the existing two archives and the default backend and `./scaffolder` entry points for GitHub and GitLab. Install the applicable peers alongside the backend package wherever those bindings are used. The preloaded catalog and direct delivery path can load both entry points without these peers.

| Binding | Exact peers |
| --- | --- |
| GitHub | `@backstage/plugin-scaffolder-backend-module-github@0.10.5`, `octokit@3.2.2`, `octokit-plugin-create-pull-request@6.0.1` |
| GitLab | `@backstage/plugin-scaffolder-backend-module-gitlab@0.12.5`, `@gitbeaker/rest@43.8.0` |

Complete the [coordinated stop of every old writer](requests.md#host-migration) before migration. Compare installed versions with the table, check source reads and rehearse each tracked preview in isolation with ticket issuance enabled, and check the broker's read access independently. Missing peers fail binding resolution with `MissingProviderPeer`. Keep the approved host, owner, repository and protected branch unchanged. An omitted host and provider on a legacy scope still select GitHub.com. Set `iacstack.readAccess.integrations` to a separate read-only integration for the broker. Limit write credentials to the Scaffolder backend. Deploy the paired modules together and regenerate previews before resuming submissions.

Older bounded proofs retain the legacy reader. A versioned proof binds the provider configuration, repository, target branch, root and destination by fingerprint. Keep the original mapping and reader for historical receipts when disabling a writer. A changed mapping makes evidence unavailable. Do not reuse IDs or redirect historical receipts during rollback.

## Registering an organization action

Select `registered` on a Git destination, scope catalog or catalog source. The branch is the protected base. These are administrator-controlled fields alongside the usual cluster, namespace and root on a destination.

```yaml
provider: registered
host: forge.example.org
owner: team
repository: infra
branch: main
publishing:
  contract: v1
  repositoryKey: approved
  bindingRevision: config-v1
  reader: broker
  writer: review
  reviewPath: pulls
  commitPath: commit
```

Both path settings are single slugs. Defaults are `reviews` and `commit`. With the example above review 31 must resolve to `https://forge.example.org/team/infra/pulls/31`. Use the named factories in place of the default modules for this installation. Supply your own implementations of the two local imports below. In split deployments, register only the readers in the IaC Stack process and keep the writer import in the Scaffolder process.

```ts
import {
  createIacstackBackend,
  type HostPublishing,
} from '@iacstack/backstage-plugin-iacstack-backend';
import { createScaffolderModule } from '@iacstack/backstage-plugin-iacstack-backend/scaffolder';
import { createBrokerReader } from './approvedReader';
import { createReviewWriter } from './approvedWriter';

const subject = {
  contract: 'v1',
  repositoryKey: 'approved',
  bindingRevision: 'config-v1',
  repository: 'https://forge.example.org/team/infra',
  target: 'main',
} as const;
const readers: HostPublishing['readers'] = [
  { ...subject, id: 'broker', create: createBrokerReader },
];
backend.add(createIacstackBackend({ readers }));
backend.add(createScaffolderModule({
  readers,
  writers: [{ ...subject, id: 'review', create: createReviewWriter }],
}));
```

The [host contract](../plugins/backend/src/scmHost.ts) and [local fixture](../tests/host-publishing.test.ts) show the exact input and output types. IDs resolve once from trusted startup registrations. Each role requires a unique ID and a matching contract, revision, key, canonical repository and target. Keep the same reviewed identity in both processes and increment the binding revision when behavior or credentials change.

- The reader returns the exact revision. Catalog reads require the pinned path, commit, regular mode and bytes. A release binding needs exact release resolution. For a reviewed catalog the reader must independently establish protected history, complete inventory and current owner and reviewer approvals before returning a snapshot. Missing capabilities disable their operations.
- For delivery the reader must implement `prepare`, `find` and `inspect`. Check conflicts including alternate extensions and the branch itself. Report all candidates for the exact correlation. Inspect the repository, task, optional request, protected target, head, parent, complete additions-only diff and current refs independently. For a merge verify the history and effective bytes at that revision. Refuse partial or unsupported histories. Return UTC timestamps and positive safe integer IDs.
- The writer receives a frozen change, file digests, an isolated workspace, initiating credential accessor, task and abort signal. It must enforce exclusive branch creation, recheck base and head, verify one parent and all regular files before creating one review, then return its numeric ID. Disable retries of uncertain mutations, auto-merge, forks and updates. Keep credentials inside the host factory. Never dispatch an action ID from a form or from configuration.

## Backend configuration

Use the [installation steps](install.md) and the [Golden Path fragment](../examples/golden-config.yaml). Select one provider per scope. Both provider and host are required when either is supplied. Omitting both keeps the original GitHub.com behavior. Bind the admin-approved repository, protected branch, module, 40-character revision, aliases, published commits, environment and identities in that scope. Keep integration secrets in backend configuration only. The example uses environment variable references.

```yaml
integrations:
  github:
    - host: github.com
      token: ${SCM_GITHUB_TOKEN}
    - host: github.example.org
      apiBaseUrl: https://github.example.org/api/v3
      token: ${SCM_ENTERPRISE_TOKEN}
  gitlab:
    - host: gitlab.example.org
      baseUrl: https://gitlab.example.org
      apiBaseUrl: https://gitlab.example.org/api/v4
      token: ${SCM_GITLAB_TOKEN}
```

Use only the needed entries. GitHub reads credentials via the Backstage provider. GitLab uses the integration token. Restrict the backend identity to repository reads, proposal branch creation and PR or MR creation. Protect both the base and `iacstack/*` namespace, deny force updates, enforce required checks and independent owner review, dismiss stale approvals and disable bot merge and bypass. Limit outbound access to the selected SCM endpoints, deny redirects at the GitLab gateway and use canonical projects without redirects. The native GitLab client owns its HTTP and retry behavior. Hosts requiring `scaffolder.requireScmUserCredentials` are declined. No user token input is accepted.

For GitHub set the following fields in the scope's existing `catalog` object. Enterprise uses the same provider with `host: github.example.org`.

```yaml
provider: github
host: github.com
owner: platform
repository: infrastructure
branch: review
```

For GitLab merge these fields into the existing scope. The alternative module host must also be listed in the scope's `sourceHosts`. The controller must independently support that source.

```yaml
sourceHosts: [gitlab.example.org]
catalog:
  provider: gitlab
  host: gitlab.example.org
  owner: platform
  repository: infrastructure
  branch: review
  module: https://gitlab.example.org/platform/modules
  revision: ${IACSTACK_MODULE_REVISION}
```

Register the three reviewed Software Templates as trusted file locations or through the host's SCM Catalog integration. For Git locations restrict ingestion to the approved, protected template repository. The plugin's published blueprint list is an explicit allowlist of name, version and full commit. It is never populated by scanning unreviewed branches.

## Enforcement and recovery

1. The [renderers](../plugins/backend/src/blueprint.ts) produce typed files. The preview stamp covers the provider, full host, repository, base, scope, module revision, alias and type policies, pinned definition and file bytes. After changing the SCM configuration regenerate pending previews.
2. The action resolves the initiating user and permissions again. It checks the exact template ref, scope, role, controller compatibility and existing stacks. The requester cannot choose a URL, action ID, token, Git ref, arbitrary file, script or merge flag. An author may propose a new version under `blueprints/` or `offerings/`. Consumption is limited to generated files under the approved root, cluster and namespace.
3. The [SCM boundary](../plugins/backend/src/scm.ts) uses the registered reader or the [compatibility bindings](../plugins/backend/src/scmCompat.ts) for reads. GitHub checks a complete tree and regular blob. Truncated trees fail closed. GitLab checks path, commit, size and encoding. Blueprint parsing also rejects invalid UTF-8, aliases, unexpected keys and unsafe references. A private, fresh workspace contains only the recomputed files.
4. Check the base commit, deterministic path-derived branch and file collisions including alternate manifest extensions. GitHub's Octokit client rejects unexpected writes, forks, base changes during preparation and force updates even when an orphan ref appears after preflight. GitLab fixes `commitAction: create`, checks the newly created source against the observed base before committing and sets `autoMerge: false`. Before opening review, both adapters reread the proposal commit and require the observed base as its only parent, the expected set of newly added paths, matching file contents and unchanged head and base refs. The native action cannot resume a half-completed operation using cached provider responses. Give the integration read access to commits, diffs and file contents.
5. Versioned catalog proposals bind the preview to the base SHA. The action reserves room for a bounded proof before publication. It opens a separate reader session to check the remote result. The proof records the task, optional request, binding fingerprint, repository, target and base, branch, head, review number, canonical URL, creation time and path digests. It omits file contents, provider credentials and raw responses. A later authorized read checks the remote evidence again. GitHub and GitLab accept a verified fast-forward or a two-parent merge with the reviewed head as second parent. Squash and rewritten histories stay unverified.
6. On a lost provider response, look up the deterministic branch and correlation through the reader. Only one candidate that passes full verification can yield a receipt. Zero, ambiguous, inaccessible or altered candidates leave the outcome unconfirmed. The portal never automatically repeats the write or deletes a branch. Inspect the task, deterministic ref, actual diff and PR or MR before manual recovery. Preserve evidence and escalate orphan cleanup to the repository owner.
7. A reviewed definition becomes selectable through an authorized pin or a verified protected snapshot. Enforce a merge-time check against the latest protected base for allowed destinations, exact bytes, regular modes, name collisions and additional paths. GitOps synchronization and Controller execution each require their own evidence.

## Local tests

See [the v0.2.0 lab record](release-0.2.0.md), [the v0.1.0 lab record](release-0.1.0.md), [failure scenarios](development-checks.md) and [earlier development results and screenshots](scm-verification.md) for the measured scope and deferred checks.

Run `npm test` for the provider contracts. Use [the Kind lab](lab.md) to run `node --import tsx lab/scm-legacy.ts` after access setup. In the dedicated [Golden Path lab](golden-paths.md), run the capture with `GOLDEN_PROVIDER=gitlab` and again with `GOLDEN_PROVIDER=github` before syncing. The latter verifies the local `origin/lab-gitops-v1` snapshot and captures a real `git diff --no-index` of the new files. Both transports intercept SCM requests in the test process. No live provider write, external IdP, production task queue or human review is established by these tests.
