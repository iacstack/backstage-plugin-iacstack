# Golden Paths for IaC Stack

Build a reusable stack graph in the portal. Keep the definition and every requested environment under human Git review. No new controller, mutable catalog database or executor credentials are involved.

![Builder with four authorized stacks in three stages](media/golden-builder.png)

## Set up a destination

1. Install the [frontend, backend and Scaffolder module](install.md). Register [golden.yaml](../examples/golden.yaml) as the trusted Catalog template `template:default/iacstack-golden`. Protect template registration, the module source repository, and both GitOps directories. Require independent ownership review, branch protection and checks. The broker must have no merge bypass.
2. Merge the [backend-only fragment](../examples/golden-config.yaml) into a scope. Supply real scope API, CA, verified identities and a compatible v0.5.0 Deployment. Every authorized cluster and namespace maps to one permitted owner, repository, base branch, immutable module commit and alias table. Repeat with distinct scopes for more destinations. Neither the browser nor a Scaffolder caller can supply a repository URL, namespace outside that user's scopes, source path, workflow alias or execution code.
3. Start with `catalog.golden.published: []`. Register only platform-vetted types. This first catalog maps network, ec2, database and ansible to approved aliases and fixed module directories. Omit any type not offered. Use an explicit set of choices for each typed input. Each identity needs Backstage sign-in, permission policy, fleet access, the appropriate grant, Kubernetes identity self-review, Stack read/list and Deployment read. The Golden Path flow needs no Kubernetes write permission.
4. Grant `iacstack.design` to platform authors and `iacstack.consume` to requesting squads. The grant actions are `design` and `consume`. One canonical user cannot both design and consume, including legacy template requests across scopes. Keep decision authority separate. Limit Backstage Scaffolder access and SCM integration credentials to the approved templates, repository and operations.

## Author, review and publish

In **IaC Stack → Golden Paths**, select a destination. Name a version such as commerce v1. Add Network, EC2, RDS and Ansible. Select each node to edit its name, fixed parameters and dependencies. Tick **Squad chooses** for inputs the requester may change. Set EC2 and RDS to depend on Network and Ansible to depend on both. Use **Preview files** to inspect the **Review blueprint** view. **Submit for review** starts a Scaffolder task and links to its output.

The action opens a proposal at `blueprints/commerce/v1.yaml`. The [portable definition](../blueprints/commerce/v1.yaml) has no cluster secrets or Git URL. It is repository data, never a Kubernetes manifest. Keep the blueprint directory outside Argo CD's source path. Reuse across scopes requires compatible type contracts and a separate reviewed pin in each authorized repository.

After an independent human reviews and merges the proposal, a platform owner pins the reviewed 40-character commit, name and version in backend configuration and reloads the host. This explicit registry is the publication boundary. Do not point production at unreviewed commits. The plugin does not independently certify branch protection or SCM approvals. Publish a new version to change a definition. Remove its pin to retire it.

![Squad request with three exposed choices](media/golden-catalog.png)

## Request a service

**Review infrastructure request** shows the generated manifests. **Regenerate preview** refreshes the files and their digest. Editing the form invalidates the preview, even if you restore an earlier value. After **Submit for review**, follow the Scaffolder task for the review link. See the [browser checks](ux-verification.md).

Choose the published version and a lowercase service prefix. For the example use orders, medium, two replicas and backups enabled. The requester sees only exposed choices. The preview shows every manifest, including fixed inputs and symbolic references. No raw secret is an allowed parameter. A secretRef is a preapproved local name and key such as `sandbox-app#db`. It travels as an opaque string in an IaCStack input. The vetted module must interpret it. Neither the broker nor the example resolves, lists or reads Secrets.

The example creates [four YAML files](../examples/golden/infra/golden/day2-operations) under `infra/<cluster>/<namespace>/` in a separate GitOps proposal. The example directory in this checkout is an isolated fixture root. Review the PR, merge through normal controls and let Argo CD synchronize the manifest directory. Follow the actual Stack states in the Fleet, entity tab, and Topology. The controller owns dependency scheduling, reconciliation and governance.

## Trust and failure handling

- The UI presents allowed options and a staged DAG. The backend rejects duplicate names and edges, missing dependencies, cycles, unsupported types, unrecognized fields, mismatched identity and non-allowlisted values. Names and paths are bounded. A graph contains 1–12 nodes with up to 8 fields per type. Fixed and exposed fields must match the complete local contract. Integers and booleans become strings only when rendering the IaCStack wire format.
- The preview uses an immutable Git Contents lookup. The backend accepts a single bounded YAML document with strict schema, no alias expansion or arbitrary tags. The action repeats identity, authorization, compatibility, Git read, validation and rendering. A digest binds the destination, files, approved source and catalog configuration. It detects stale previews. It supplies no signing or human authorization.
- The installed action uses the same [governed Scaffolder publisher](scm.md) as individual requests. A deterministic branch for the file set, per-path collision checks and existing stack reads prevent blind duplicate creation. A conflicting or interrupted operation must be inspected by task, branch and PR before resubmission. Concurrent overlapping proposals still need protected-branch validation at merge time. No auto-merge, direct apply, mutable status write or Workflow creation is offered.
- The browser starts the standard Scaffolder task with a JSON payload and preview digest. Do not accept free text, secret values, dynamic scripts or arbitrary URLs. As with other software templates, protect task records, restrict template registration and enforce input policy before exposing generic Scaffolder APIs. The backend uses only the selected SCM integration. A lost task acknowledgement is not an instruction to submit again.

See [multi-SCM verification](scm.md) for the current adapters and limits. The original development evidence below predates this change.

## Development verification

[Fixture commit 17c910e](https://github.com/iacstack/backstage-plugin-iacstack/tree/17c910e52f32ed37af0fad5686e399441350d3ba) · controller and OpenTofu runner v0.5.0 · Kind 1.35.0 · Argo Workflows 4.1.7 · Argo CD Core 3.6.7. The example aliases use the provider-free offline preview and ignore the fictitious module source. No EC2, RDS or Ansible infrastructure was provisioned.

The complete automated suite had **25 passes, 0 failures and 0 skips** including the previous 21 checks. Additional Golden Path scenarios below are counted separately from the [retry exercise](retry.md).

| Scenario | Result | Boundary |
| --- | --- | --- |
| G1 · Authoring | Pass | Edge and the actual plugin rendered three stages, four nodes, fixed inputs and three exposed fields. A cycle disabled preview |
| G2 · Access and failures | Pass | Both actors rejected in the wrong role. Wrong template, stale digest, fixed-field injection, unknown namespace and duplicate submission refused |
| G3 · Consumption | Pass | Real Scaffolder action handler with a synthetic task and GitHub write transport. All four proposed contents matched what the browser displayed. Zero direct stack creations |
| G4 · Git readback | Pass | Backend read the actual public definition by pinned SHA. All four rendered YAML files matched the committed files byte for byte |
| G5 · GitOps and controller | Pass | Argo CD synced only the pinned example path. Network started while the other three waited. All four finished Ready/NoChanges. Application Synced/Healthy |
| G6 · Packaged plugin | Pass | Both read-only Kubernetes users, denied writes, unmapped principal denied, correct roles and topology and v0.5.0 retry unavailable |
| G7 · Release review | Deferred | A full production-style Scaffolder queue, GitHub writes for these two proposals, protected human PR approval, merge and publication were outside this exercise |

The test host uses synthetic Backstage users with distinct real Kubernetes accounts. The initial browser harness selected an actor before guest sign-in completed and then used a fixed identity in the negative action test. The corrected harness waits for sign-in and resolves each task initiator. The recorded passes use that corrected path. The first proposal's publication was simulated in memory. Git readback and CD used the separate test commit in the existing development PR. Do not treat the fixture as an approved catalog release.

### Reproduce locally

Use a fresh private directory, the reviewed v0.5.0 controller source archive and an empty Kind name. The runner image must be available locally. Set CHROME to an installed Chromium-compatible executable. Run from the plugin checkout with its dependencies installed and both packages built. In WSL use the respective native path for each shell.

```bash
export IACSTACK_LAB="$PWD/.lab/golden"
mkdir -p -m 700 "$IACSTACK_LAB"
bash lab/golden.sh "$IACSTACK_LAB" install "$RELEASE_SOURCE"
GOLDEN_LAB=1 CAPTURE="$IACSTACK_LAB/screens" npm run demo
rev=17c910e52f32ed37af0fad5686e399441350d3ba
bash lab/golden.sh "$IACSTACK_LAB" sync "$rev"
node --import tsx lab/golden-check.ts "$rev"
bash lab/golden.sh "$IACSTACK_LAB" cleanup
```

Preserve only sanitized outputs. Dispose of this lab's private credentials. The lab script restricts CD to IaCStacks in the dedicated namespace and an explicit Git revision.
