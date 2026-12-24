# Reviewed Git publishing

Use the [Backstage action modules](https://backstage.io/docs/features/software-templates/builtin-actions/) through the trusted [IaC Stack module](../plugins/backend/src/scaffolder.ts). Register the module once in the Scaffolder backend. Its public action IDs are `iacstack:propose` and `iacstack:golden`. Confirm both in the host at `/create/actions`. The module constructs the official handlers internally. The portal does not need globally registered provider actions. Granting generic publish, fetch or branch actions to requesters could bypass the policy. Review [Scaffolder authorization](https://backstage.io/docs/features/software-templates/authorizing-scaffolder-template-details/) and restrict template ingestion, editing and execution.

## Provider matrix

| Administrator setting | Official module and action examined | Capability and evidence |
| --- | --- | --- |
| `github` | `@backstage/plugin-scaffolder-backend-module-github` 0.10.5 · `publish:github:pull-request` | Existing repository. GitHub.com and Enterprise API shapes tested with local transports. GitHub.com also passed a [live pinned read and review-only PR](https://github.com/iacstack/backstage-plugin-iacstack/pull/6) in the dedicated lab. Enterprise remains simulated. |
| `gitlab` | `@backstage/plugin-scaffolder-backend-module-gitlab` 0.12.5 · `publish:gitlab:merge-request` | Existing repository, one group and one project slug. Local transport for GitLab API v4. No nested groups or custom subpaths. |
| `bitbucketCloud` | `@backstage/plugin-scaffolder-backend-module-bitbucket-cloud` 0.3.14 · `publish:bitbucketCloud:pull-request` | Disabled. If the source exists the action can skip the file copy and commit and proceed to PR creation. |
| `bitbucketServer` | `@backstage/plugin-scaffolder-backend-module-bitbucket-server` 0.2.29 · `publish:bitbucketServer:pull-request` | Disabled for the same existing-branch race. A preflight lookup alone cannot close it. |
| `azure` | `@backstage/plugin-scaffolder-backend-module-azure` 0.2.29 · `publish:azure` | Disabled. The module examined registers repository publication without the required existing-repository PR operation. |

Only the first two action packages are dependencies. Audited with `@backstage/integration` 2.4.0 and `@backstage/plugin-scaffolder-node` 2.0.0. Requalify the SDK hooks and action checkpoints before changing pins. An unavailable provider disables Golden Path submission and hides legacy links. A missing integration or invalid token fails the task. Never fall back to a direct push.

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
2. The action resolves the initiating user and permissions again. It checks the exact template ref, scope, role, controller compatibility and existing stacks. The requester cannot choose a URL, action ID, token, Git ref, arbitrary file, script or merge flag. An author may propose only `blueprints/<name>/<version>.yaml`. A consumer or legacy template can propose only generated files under `infra/<cluster>/<namespace>/`.
3. The [SCM boundary](../plugins/backend/src/scm.ts) uses the selected Backstage integration and the module's SDKs for reads. GitHub checks a complete tree and regular blob. Truncated trees fail closed. GitLab checks path, commit, size and encoding. Blueprint parsing also rejects invalid UTF-8, aliases, unexpected keys and unsafe references. A private, fresh workspace contains only the recomputed files.
4. Check the base commit, deterministic path-derived branch and file collisions including alternate manifest extensions. GitHub's Octokit client rejects unexpected writes, forks, base changes during preparation and force updates even when an orphan ref appears after preflight. GitLab fixes `commitAction: create`, checks the newly created source against the observed base before committing and sets `autoMerge: false`. Before opening review, both adapters reread the proposal commit and require the observed base as its only parent, the expected set of newly added paths, matching file contents and unchanged head and base refs. The native action cannot resume a half-completed operation using cached provider responses. Give the integration read access to commits, diffs and file contents.
5. Versioned catalog proposals bind the preview to the base SHA. An exact replay can recover the same open review only after confirming the original task, proposal, head, parent and file contents. An orphan or ambiguous match remains a conflict. Only a validated review URL and expected names or definition path return to the task. Treat a timeout, missing task acknowledgement, existing branch or malformed response as uncertain. Inspect the task, deterministic ref, actual diff and PR or MR before recovery. Preserve evidence and escalate orphan cleanup to the repository owner. Concurrent proposals with overlapping file sets or a moving target still require a protected merge-time collision and diff check. Keep branch ownership exclusive to the trusted publisher. Require a merge-time check against the latest protected base for allowed destinations, exact previewed file bytes, regular file modes, file and identity collisions, and no additional paths. A provider diff may be capped and refs may move after verification. The portal never retries a proposal automatically. SDK handling of an explicit rate-limit response is provider-specific. After a lost response reconcile the provider state manually.
6. A reviewed definition becomes selectable only when a platform owner pins its merged commit. After separate manifest review, GitOps and the controller handle synchronization and execution.

For a future provider, add an explicit administrator selector and reviewed implementation of the typed `Repository` boundary in the backend, using an official action with create-only semantics and immutable reads. Require tests for pre-existing and racing refs, output URL validation, wrong scope, credential handling and exact file bytes before enabling it. No action IDs or code are loaded from configuration.

## Local tests

See [the v0.2.0 lab record](release-0.2.0.md), [the v0.1.0 lab record](release-0.1.0.md), [failure scenarios](development-checks.md) and [earlier development results and screenshots](scm-verification.md) for the measured scope and deferred checks.

Run `npm test` for the provider contracts. Use [the Kind lab](lab.md) to run `node --import tsx lab/scm-legacy.ts` after access setup. In the dedicated [Golden Path lab](golden-paths.md), run the capture with `GOLDEN_PROVIDER=gitlab` and again with `GOLDEN_PROVIDER=github` before syncing. The latter verifies the local `origin/lab-gitops-v1` snapshot and captures a real `git diff --no-index` of the new files. Both transports intercept SCM requests in the test process. No live provider write, external IdP, production task queue or human review is established by these tests.
