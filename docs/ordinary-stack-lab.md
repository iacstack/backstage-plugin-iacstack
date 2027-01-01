# Ordinary stack observation on I6

This experimental path is disabled by default. [ADR 0031](adr/0031-observe-ordinary-stack-090.md) covers **My Requests** detail and individual refresh for a new [authorized Scaffolder flow](scaffolder-flows.md). A missing lease, installation mismatch, stale admission or denied read leaves the independently authorized creation receipt available. The user can refresh the same request without submitting it again.

## Backend and operator responsibilities

Use one ordinary Offering with no wire profile, native runtime or delegated runtime. Keep the existing encoder. The target must use Git and the reviewed template. The only supported integration here is a static Argo alias named `governed` with managed approval, review digest, technical authorization and ControllerClaimV1. Use a module pinned by commit with a reversible, namespace-local effect and a policy requiring review of an actual change.

The protected `iacstack.scopes[].ordinaryStackLab` [schema](../plugins/backend/src/ordinaryProfile.ts) describes an operator attestation. Set `sharedNamespace: true`, a loopback TLS origin and a pinned CA file. Specify Deployment name, namespace, version `v0.9.0` and an image pinned by its platform manifest digest. Keep grants individual with provenance and only `observeIntent`. Require the Backstage permission, current history rights and verified group membership where applicable. Allow discovery, identity and access reviews, and named GET for the Deployment, the installation's `iacstack-capabilities` ConfigMap and the specific stack. Give the user no list or decision rights.

The verifier is outside the plugin. It must independently authenticate the issuer, immutable installation, isolated API, deployment ownership, pods, RBAC including protection of the ConfigMap, actual served and stored CRDs and build chain. Protect the configuration and evidence from requesters, repository content and publishing actions. Use SHA-256 of the actual artifact bytes. Keep OCI index, platform manifest and runtime image ID distinct. A local manager or chart version cannot attest a pod. The source chart defaults to an older binary. Never deploy that default. Use the reviewed I6 build, Composition disabled, only Output Contracts enabled for discovery and an explicit configuration revision. The manager must publish the lease itself. Use at most one hour between issue and expiry.

The backend binds the stable [installation identity](../plugins/backend/src/ordinary090.ts) to the preview and flow record. The protected importer links the same tenant, request UUID, task, destination, stamp, journal source, exact path, file SHA-256 and installation to the admission. Record the actual admission response, checking only the documented false defaults for suspend and lifecycle destroy. Bind its UID, generation, raw spec fingerprint and the synchronizer's full Git revision annotation. After the first Workflow UID appears, freeze its name, UID, sequence, Controller intent hash and a separate plugin fingerprint of the raw intent. Never update that reference for a retry. The Controller hash is opaque. The plugin fingerprint uses the existing sorted JSON helper. The [host evidence schema](../plugins/backend/src/flow.ts) is backend-only.

An independent reader can additionally import review, approved head, base and merge after checking the target, PR number, task, exact commit and resulting files. For this profile, bind the integrated file set with the fingerprint of sorted path and digest objects. Import sync separately. No destination SCM credential is needed in the plugin. Removing review, integrated and sync fields must preserve correlation. Remove the profile to disable live observation without touching the journal.

## One authorized CI exercise

Use one dedicated ephemeral Linux amd64 executor with an approved, no-cost local inventory, egress blocked and a cleanup owner and deadline. Keep the existing Composition workflow separate. The [checkpoint tool](../lab/ordinary-kind.ts) performs read-only checks against an operator-provisioned lab. It cannot provision infrastructure, verify a human's identity by itself, create or merge a PR, approve a plan or trigger execution. Store the private inputs under `$RUNNER_TEMP/ordinary-i6` with mode 0700. Run each checkpoint from the clean plugin checkout in CI with `REVIEWED_SHA` set to its exact commit. A checkpoint writes an exclusive local marker. Stop on any missing proof or inconclusive write and keep the same ID.

1. Provision a single-node Kind named `ordinary-i6-<run>` with its own kubeconfig. Use the exact [source lock](../conformance/controller/0.9.0/revision.json), all seven base CRDs, real Argo, digest-pinned controller and runner and a reviewed WorkflowTemplate with an apply step. Use an isolated Gitea, actual Backstage and Scaffolder with delegated identity and a separate synchronizer. No customer repository or production credentials. Validate real images, Pod readiness, required approval, claim fencing and the effect probe before confirmation.
2. Supply the clean I6 checkout as `controller/`, the Kind `kubeconfig`, and files named `reader`, `chart`, `rendered`, `cli`, `module`, `inventory` with the exact measured bytes. The protected JSON inventory includes manifest digests, the controller image ID, WorkflowTemplate spec fingerprint, Controller integration hash and the installer's checks. Use the tool's strict environment.json schema with the exact scope and mapped actor. Run `node --import tsx lab/ordinary-kind.ts preflight` **before the only confirmation**. The operator's independent verifier needs inventory access. Never assign these rights to the portal.
3. In the squad portal check the preview and confirm once. Record the original ID and one reservation, delegated task and PR. A different reviewer checks the exact head and files in the disposable Gitea. Identify automated Git review explicitly. Use a two-parent merge after authorization. Let the isolated synchronizer deliver the commit once. Do not apply a replacement manifest. Preserve a read-only local Git mirror at `mirror.git` and a protected `order.json` following the tool's schema.
4. At each checkpoint capture authorized HTTP JSON from the same ID as `readback.json`, `progress.json` for its handle and `timeline.json`. Supply the independently verified observation as `fact.json` and the effect probe's JSON array as `effects.json`. At the live pending gate the array must be empty. Run `node --import tsx lab/ordinary-kind.ts plan`. A Workflow stuck in Pending requires diagnosis of Argo reconciliation, scheduling, images, service accounts and mounts. Do not submit again.
5. An independent human must check the exact plan through the Controller's supported interface and approve only if appropriate. Never substitute a resume or scripted decision. Preserve the protected human audit as `decision-audit.json` with actor, request, decision object UID and plan fingerprint from the checked marker. After closure recheck the claim and exactly one functional effect by Workflow UID, claim UID and time. Reopen the original My Requests link, compare the screen with the Controller and refresh the files. Run the same tool with `final`.
6. Remove only optional Git and sync observations. Refresh that ID and run `detached`. Revoke only the named stack GET, refresh both views and run `revoked`. Finally remove request history access and verify 404 without cached details. Record sanitized timestamps and cleanup, then remove only this lab's resources, volumes and credentials. Never archive plans, tokens, kubeconfigs, raw HTTP responses or private inputs.

For local regression coverage run `npm test`, `npm run build` and `CHROME=/path/to/chromium node --import tsx lab/ordinary-browser.ts`. The browser regression uses synthetic Scaffolder and Kubernetes data. It cannot replace the CI exercise.

## Read an existing order without repeating the decision

Use the protected original journal, installation, importer and signed-in squad session while the isolated lab is still live. Verify that the order originated in the authorized flow with D5 observation enabled. A CLI decision alone has no Backstage request identity. A standalone stack, a previous installation or an expired environment cannot be attached retrospectively. Stop if the binding is missing. Never recreate an order, add a grant, replay a decision or manufacture a missing checkpoint.

The [Playwright reader](../lab/ordinary-portal.ts) accepts an existing authenticated page with service workers blocked, the exact loopback page and plugin API base URLs, and the request UUID and stack name from the protected operator record. Use an isolated context with no mock routes, recording, traces or external traffic. It opens My Requests, checks the receipt and timeline, clicks the named resource refresh and compares the visible status to the private, non-cacheable responses. It permits the host's local settings batch read. All plugin requests are read-only.

```ts
import { readPortal } from './lab/ordinary-portal';

const target = { request: order.request, name: environment.name };
const latest = await readPortal(page, entry, apiBase, target, 'observed');
```

For the default development host use `http://localhost:3000/iacstack` and `http://localhost:7007/api/iacstack`. Use the host's actual mount paths. Keep the returned `detail`, `progress` and `timeline` only in the operator's private temporary directory as `readback.json`, `progress.json` and `timeline.json`. Refresh both responses within 30 seconds of comparison. Use the same clean CI checkout, protected environment, `order.json` and `fact.json` as above. The independent check uses the mapped stack reader. It needs no Argo access, Git mirror or admin kubeconfig.

- If the first screen was captured before admission with `readPortal(page, entry, apiBase, target, 'receipt')`, retain that original triple as `receipt.json`. Run `node --import tsx lab/ordinary-kind.ts return`. The UUID, resource handle, creation time, receipt time and journal event must match. Keep an already recorded decision untouched.
- Without this first capture, run `node --import tsx lab/ordinary-kind.ts snapshot`. This compares the retained receipt and current observation only. It cannot establish what was visible before admission.
- For an existing checkpoint exercise use `'plan'` while the original plan awaits independent review, `'observed'` after closure or removal of optional signals and `'revoked'` for a denied named read. The protected operator keeps the CLI audit separate. Only the independent reviewer can decide a pending plan after inspecting it. Never decide again on a completed attempt.

Neither comparison writes a marker, supplies missing approval evidence or qualifies D5-13. Preserve the original checkout and markers for the full five-checkpoint exercise. Never archive raw responses, tokens, identities or plan data. On a mismatch, stop and investigate the same request.

## Local readback up to Pending

The [isolated experiment](../lab/ordinary-envtest.sh) checks a new disposable request. It cannot recover an earlier ID or qualify D5-13. Never import its records into a real installation. The operator checks above remain independent.

Use a Linux amd64 lab with Bubblewrap, unprivileged network namespaces, Git, iproute2, OpenSSL, Python with PyYAML, Helm 3.19.4, Go 1.26.12 with the I6 module cache, Chromium, Node 24, installed workspace dependencies and the built 0.5.0 frontend. Set absolute paths for the clean `I6_SOURCE` checkout at `81e31b07149e99becf37a5012faa8b7c2860ff6c`, `KUBEBUILDER_ASSETS` with the Kubernetes 1.35.0 envtest binaries including kubectl, the `WORKFLOW_CRD` YAML for workflows.argoproj.io, `HELM` and `CHROME`. Use Node and Chromium under /usr or /opt. The launcher checks the I6 source, tree, CRDs, manager and Workflow CRD hashes before starting.

```bash
set -euo pipefail
plugin="$PWD"
work=$(mktemp -d)
export I6_SOURCE KUBEBUILDER_ASSETS WORKFLOW_CRD HELM CHROME
export I6_MANAGER="$work/manager" I6_CONTROL="$work/control"
(
  cd "$I6_SOURCE"
  export CGO_ENABLED=0 GOTOOLCHAIN=local GOPROXY=off
  go build -mod=readonly -trimpath -o "$I6_MANAGER" ./cmd
  go build -mod=readonly -o "$I6_CONTROL" "$plugin/lab/ordinary-envtest.go"
)
mkdir "$work/results"
bash lab/ordinary-envtest.sh "$work/results"
```

Each invocation creates an isolated API server and etcd with loopback only. The Controller runs as a process. No existing kubeconfig is used. The plugin registers the order with its SQLite journal. Identity, Scaffolder dispatch and the PR receipt use test doubles. A separate local synchronizer checks the Git blob against the dispatch digest and creates one IaCStack with the revision annotation. The Controller creates a Workflow. There is no Argo executor. The lab checks the UID, generation, spec, revision, attempt and Workflow against the admission. It checks both served versions and reads the same v1alpha1 path used by the plugin.

Chromium opens My Requests, reads the timeline and clicks the resource refresh button on each visit. A local HTTPS test transport relays the API discovery, capabilities and stack snapshots. The identity and access reviews are simulated. Without a Deployment the reader must withhold correlation. Only the test transport supplies a temporary synthetic Deployment to exercise the positive read. The browser must then show Pending, attempt 1, no decision and 0/1. Withdrawing that fixture must hide the Controller status again. The request ID, handle and PR receipt must remain unchanged.

Expect four screenshots and a small `trial.json` with `d5_13: false`. One dispatch and one receipt are required per run. No approvals, claims, pods or plan execution are expected. The journal and API credentials live only in temporary storage. The report contains a summary of journal events. It cannot be used as an operator checkpoint.

## Separate direct Composition trial on the published 0.9.0

The optional `portal-090` case in [Kind qualification](../.github/workflows/kind.yml) is a direct Composition with one child and the published quickstart module. It is independent of the ordinary Git and manual approval checkpoints. It cannot qualify those checkpoints or enable a production release profile.

On a reviewed development SHA in the public repository, use the standard hosted Linux runner, `argo`, `execute` and `tofu`. Supply only a one-time public RSA certificate as base64 DER in `evidence_certificate`. Keep its private key outside GitHub. The job checks the official chart, source, public vectors, CLI, Linux manager image and extracted executable. It runs the manager locally with the chart's service account on an isolated Kind API. The direct template uses the published runner, its verified OpenTofu installer and a pinned Git commit. There is no approval step for this destination.

The [browser](../lab/official090.mjs) uses the compiled portal and API, lab identity and local Scaffolder task envelope. The [independent checker](../lab/official090.py) checks the parent and child identities, Workflow attempt, published runner, and content of a new ConfigMap in the disposable cluster. It requires a final read on the original My Requests URL. The SQLite journal, screenshots and scoped evidence are encrypted for the operator. The job removes its cluster and retains only the encrypted archive for one day. Inspect the protected journal before considering a retry. Never submit a replacement for an unknown result.
