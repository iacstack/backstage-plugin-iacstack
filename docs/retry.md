# Delegated retry

The plugin requires controller v0.6.0. The [two-context Kind exercise](release-0.2.0.md) used the exact published image, chart, CLI and matching CRDs. The operator needs a confirmed finish without observation loss. A successful retry record must have confirmed closure.

## Operator flow

In **Requests → Manual retry**, inspect the target, sequence, attempt, Workflow UID and intent hash. Cancel to send nothing. Confirm once to submit one immutable request. Controller eligibility and permission to submit are independent. Missing eligibility means unknown. A false observation shows the controller's diagnostic. An existing request, missing evidence, incompatible runtime, untrusted target or failed permission check disables submission.

The portal posts only a confirmation bound to the previous attempt and stack snapshot. The backend rereads the Stack, checks the user's frozen effective target against the inventory and builds the exact [CLI](https://github.com/iacstack/iac-stack-controller/blob/ec20cee51f28b1d1ff482939f8c433f3ed59cad6/internal/cli/retry.go) request from the original Kubernetes response. Its [snapshot](https://github.com/iacstack/iac-stack-controller/blob/ec20cee51f28b1d1ff482939f8c433f3ed59cad6/internal/execution/requests.go) includes null entries for missing keys and the original execution binding. The browser receives neither the snapshot contents nor any runner credentials. The controller owns failure classification, claim safety, scheduling, windows, reapproval and reservation.

A strict CREATE uses `retry-<previous-workflow>`. A conflict or ambiguous transport response permits readback by that name with exact type, namespace, UID presence and spec checks. Never blindly resubmit. The portal follows the receipt by name, UID and spec digest. A controller-linked record can be reopened while the Stack still references it. Submitted, accepted, running and terminal results are distinct. An original failed RunRequest stays failed. A successful retry can therefore appear next to a blocked **another retry** indicator. No administrative annotation, execution creation, slot increment, Stack mutation or direct executor control is involved.

[Browser receipt](media/v02/retry-official.png) · [Retained attempts](media/v02/history.png)

## Access

Set `deployment.version` and the target's `authorizedRunner` to `v0.6.0`. Use the exact qualified `deployment.image`. Verify the runner provenance and alias registration independently. The live deployment, discovery, controller capabilities and attempt must agree.

Require Backstage permission `iacstack.retry` and the grant actions fleet, detail, execution, requests and retry. Never combine decide and retry. Use an individual verified Kubernetes subject, discovery, SelfSubjectReview, SelfSubjectAccessReview, named Deployment read, scoped Stack reads and the following additional Role rule in the target namespace.

```yaml
- apiGroups: [iacstack.io]
  resources: [iacstackretryrequests]
  verbs: [get, create]
```

The retry resource needs no list, update, patch or status permission. Native CREATE cannot restrict a reference inside a spec. Isolate namespaces or add an admission policy for direct Kubernetes users. Never expose broker tokens. [Full permission model](install.md#authorization).

## Reproduce in Kind

Prepare the [dedicated lab](lab.md) through parity and measurement with the matched CLI. Stop any demo on this lab first. In the same shell use the dedicated directory and the source tree pinned by the installer.

```bash
bash lab/retry.sh "$IACSTACK_LAB" "$IACSTACK_LAB/iac-stack-controller-0.6.0"
export RETRY_LAB=1
node --import tsx lab/retry.ts
CHROME=/path/to/chromium CAPTURE="$IACSTACK_LAB/screens" npm run demo
RETRY_READBACK=1 CHROME=/path/to/chromium CAPTURE="$IACSTACK_LAB/mobile" npm run demo
```

Use [the cleanup instructions](lab.md#cleanup). Preserve sanitized observations separately. On the frozen candidate, CLI status provides the new Workflow UID, sequence, closure and eligibility. The attempt number comes from Kubernetes. Attempt 0 is the first attempt. An absent value must stay unknown.

On any runtime change recheck the CLI, CRDs, snapshot encoding, claim safety, closure, uncertainty, authorization and controller retry cases R01–R09. The local portal race covers concurrent submissions, not HA failover. Require independent reviewers for a human trial.
