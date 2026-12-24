# Delegated retry in development

**Status** · Isolated Kind tests passed for [controller af0d649836f501a9d2e931a20eec309da84dc689](https://github.com/iacstack/iac-stack-controller/tree/af0d649836f501a9d2e931a20eec309da84dc689). The [published v0.5.0](qualification.md) profile keeps this action unavailable. See [v0.1.0 compatibility and results](release-0.1.0.md). This experimental profile also requires a confirmed finish without an observation loss. A successful retry record must have confirmed closure.

## Operator flow

In **Requests → Manual retry**, inspect the target, sequence, attempt, Workflow UID and intent hash. Cancel to send nothing. Confirm once to submit one immutable request. Controller eligibility and permission to submit are independent. Missing eligibility means unknown. A false observation shows the controller's diagnostic. An existing request, missing evidence, incompatible runtime, untrusted target or failed permission check disables submission.

The portal posts only a confirmation bound to the previous attempt and stack snapshot. The backend rereads the Stack, checks the user's frozen effective target against the inventory and builds the exact [CLI](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/internal/cli/retry.go) request from the original Kubernetes response. Its [snapshot](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/internal/execution/requests.go) includes null entries for missing keys and the original execution binding. The browser receives neither the snapshot contents nor any runner credentials. The controller owns failure classification, claim safety, scheduling, windows, reapproval and reservation.

A strict CREATE uses `retry-<previous-workflow>`. A conflict or ambiguous transport response permits readback by that name with exact type, namespace, UID presence and spec checks. Never blindly resubmit. The portal follows the receipt by name, UID and spec digest. A controller-linked record can be reopened while the Stack still references it. Submitted, accepted, running and terminal results are distinct. An original failed RunRequest stays failed. A successful retry can therefore appear next to a blocked **another retry** indicator. No administrative annotation, execution creation, slot increment, Stack mutation or direct executor control is involved.

[Eligible attempt](media/retry-eligible.png) · [Separate receipt and original request](media/retry-result.png) · [Mobile readback](media/retry-mobile.png)

## Explicit lab opt-in

Use a separate backend scope. Set deployment.version and each allowed target's authorizedRunner to the full controller commit above. Set deployment.retryImage to the verified controller image reference including the full SHA-256 manifest digest. See [the test host](../demo/lab.ts). These are operator attestations. Verify the build provenance yourself. A tag alone, CRD alone, mismatched Deployment, partial rollout or unknown SHA is insufficient. The preview profile enables only the retry mutation. The release profile retains its own action checks.

Require Backstage permission `iacstack.retry` and the grant actions fleet, detail, execution, requests and retry. Never combine decide and retry. Use an individual verified Kubernetes subject, discovery, SelfSubjectReview, SelfSubjectAccessReview, named Deployment read, scoped Stack reads and the following additional Role rule in the target namespace.

```yaml
- apiGroups: [iacstack.io]
  resources: [iacstackretryrequests]
  verbs: [get, create]
```

The retry resource needs no list, update, patch or status permission. Native CREATE cannot restrict a reference inside a spec. Isolate namespaces or add an admission policy for direct Kubernetes users. Never expose broker tokens. [Full permission model](install.md#authorization).

## Earlier development results at 39539fc

21 automated tests passed, zero failed or skipped. The separate matrix below counts each named scenario once after fixes. **16 passed, 0 failed, 4 deferred.** The matrix covers selected checks from [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/39539fc45fab413bbf6b64b2ef5909c80e5d18f1/docs/design/rfc-004-backstage-integration.md) and [RFC-005](https://github.com/iacstack/iac-stack-controller/blob/39539fc45fab413bbf6b64b2ef5909c80e5d18f1/docs/design/rfc-005-change-windows.md). It does not certify every variant.

| Case | Result | Observed scope |
| --- | --- | --- |
| 01 · B01 | Pass | Compiled portal, Catalog entity limited to east, two contexts visible globally |
| 02 · B02 | Pass | [Existing single proposal](https://github.com/iacstack/backstage-plugin-iacstack/pull/3) at 8619e41 synced and healthy in Argo CD Core |
| 03 · B03, B18 | Pass | [Existing blueprint](https://github.com/iacstack/backstage-plugin-iacstack/pull/4) at 7c777f2 synced and healthy, four NoChanges outcomes and live topology |
| 04 · B04 | Pass | Published CLI matched state, reason and driftPending on 100 stacks. 20 warm reads, p95 24 ms, process RSS 291 MiB |
| 05 · B05 | Pass | Two same-name stacks, denied scope, missing CA without false count, recovery |
| 06 · B09 | Pass | Concurrent slot requests returned 200 and 409, one accepted sequence, Ready/NoChanges |
| 07 · B10 | Pass | OnDemand ConfigMap change, Verified, nine steps, claim, unchanged definition generation |
| 08 · B11, B13 | Pass | Disallowed override, stale snapshot, cross-scope user, swapped token and reviewer-as-requester denied |
| 09 · B12, B17 | Pass | Retained Workflow UID, history, step logs and private count summary before and after deleting the completed plan Pod. Requester received 403 |
| 10 · B07, B08 | Pass | Synthetic Reject delivered to the matching Argo suspend node, no claim, execution blocked by design |
| 11 · B07, B08 | Pass | Synthetic Approve delivered on another plan. Wrong plan, receipt, missing CHG and stale replay denied. No claim or apply |
| 12 · B15 | Pass | v0.5.0 reports retry unavailable. West upgraded with six CRDs, matching RBAC and pinned controller while east remained on the release |
| 13 · R01, R02 | Pass | Two HTTP 200 responses, one GitOps request UID, Accepted → Running → Succeeded/NoChanges, sequence 1 → 2 and attempt 0 → 1 |
| 14 · R03, R08 | Pass | Live mismatched execution UID, injected override, missing confirmation, substituted request UID and stale replay denied. Beta lacked create. Operator could not create or patch Stacks or Workflows |
| 15 · R06 | Pass | Browser cancel sent zero commands. Confirmation produced one request per exercise. Both OnDemand retries used local-a despite a local-b default and ended RunSucceeded. Original records remained Failed |
| 16 · B11, B17 | Pass | Fresh mobile session showed the bound receipt and NotTechnicalFailure. Three retry pairs each had two execution UIDs and one intent digest. CLI matched eligibility, reason for blocking, sequence and UID |
| 17 · R02, R03 | Deferred | Live response loss, automatic retry race, dependency loss and HA failover. Transport loss and stale snapshots have unit coverage |
| 18 · R04, R05, R07 | Deferred | Joint policy, post-claim uncertainty, external state reconciliation and change-window transitions on the frozen controller |
| 19 · B07, B16 | Deferred | Actual human approval and rejection through the full managed lifecycle, external unassisted onboarding and enterprise sign-in |
| 20 · B14, B15, R09 | Deferred | Production-like admission, extended failures, existing corporate portal rolling upgrade and rollback |

The lab used Kubernetes 1.35.0, Argo Workflows 4.1.7 and Argo CD Core 3.6.7. The candidate controller manifest digest was `sha256:9f519ad33c6d764728672320aa41385c2a15d8fc1d75ad2e708aa3e3751479ee`. Its CLI ran over the local OpenTofu runner base. Provider-free previews never provisioned AWS resources. Real Kubernetes subjects and controller executions were used. The Backstage test host supplied synthetic identities and an allow policy. Playwright forwarded the confirmed command to that host. The guest refresh route returned 404 before the expected test-only fallback. No new PR, merge or production rollout occurred.

The first run exposed three corrections. An idle Stack lacked execution data. The backend now accepts it. The OnDemand receipt reports RunSucceeded while the continuous receipt reports NoChanges. The corrected browser assertion passed on a new stack. The original review fixture stopped after delivery and produced InvalidExecutionContract. The corrected example emits Blocked, verified on separate plans with both decisions Delivered and final ExecutionBlocked. The technical decision test used an isolated lab driver with no apply stage. Human review remains outstanding.

## Reproduce in Kind

Start with the [two-cluster lab](lab.md) through measure.ts. Stop the demo before starting another session. Use the same dedicated directory. The optional exercise expects Docker Desktop's containerd image store, jq, Linux amd64, and an unmodified LF source archive at the exact commit. The example assumes an existing read-only Git clone named by CONTROLLER_CLONE. Source and images stay local.

```bash
set -euo pipefail
rev=af0d649836f501a9d2e931a20eec309da84dc689
src="$IACSTACK_LAB/candidate"
mkdir "$src"
git -C "$CONTROLLER_CLONE" -c core.autocrlf=false archive "$rev" | tar -x -C "$src"
export KUBECONFIG="$IACSTACK_LAB/west.yaml"
test "$(kubectl config current-context)" = kind-iacstack-backstage-v1-west
repo=localhost/iacstack-backstage-v1-retry
docker build --target controller -t "$repo:af0d649" "$src"
cp "$src/Dockerfile" "$IACSTACK_LAB/cli.Dockerfile"
cat >> "$IACSTACK_LAB/cli.Dockerfile" <<'EOF'

FROM ghcr.io/iacstack/iacstack-runner-opentofu:v0.5.0 AS smoke
COPY --from=cli-build /iacstack /usr/local/bin/iacstack
EOF
docker build --target smoke -f "$IACSTACK_LAB/cli.Dockerfile" -t "$repo-cli:af0d649" "$src"
kind load docker-image "$repo:af0d649" "$repo-cli:af0d649" --name iacstack-backstage-v1-west
docker run --rm --entrypoint cat "$repo-cli:af0d649" /usr/local/bin/iacstack > "$IACSTACK_LAB/cli-dev"
chmod 700 "$IACSTACK_LAB/cli-dev"
bash lab/retry.sh "$IACSTACK_LAB" "$src"
export RETRY_LAB=1
node --import tsx lab/retry.ts
CHROME=/path/to/chromium CAPTURE="$IACSTACK_LAB/screens" npm run demo
RETRY_READBACK=1 CHROME=/path/to/chromium CAPTURE="$IACSTACK_LAB/mobile" npm run demo
```

Use these names only if absent before the exercise. Stop lab processes and follow [cleanup](lab.md#cleanup). Remove only the two extra image tags you built after checking digests. Keep the sanitized results separate from secrets, raw API output, plans and kubeconfigs.

## Before enabling a future controller release

1. Freeze the controller, CLI, CRD versions and image digests. Recheck [the development contract](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/docs/design/rfc-005-007-development.md), RetrySpec byte encoding, UID readback and the final closure, uncertainty and capability semantics. Review any SHA allowlist change explicitly.
2. Require green CI, schema checks and the affected Kind cases on those pins. Compare blocked, unknown and eligible observations with the CLI. Prove no unsafe retry for post-claim uncertainty and no excess writes under concurrent submissions. Keep v0.5.0 negative coverage.
3. Agree on isolated identities, namespaces, admission, rollback, evidence retention and named human decision-makers. Review the release combination with the platform owner. Persistent history, MCP changes and proposed RFC-008 fields are outside this plugin change.
