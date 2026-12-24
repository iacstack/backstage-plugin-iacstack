# Contract questions for David

These are integration observations against the [v0.5.0 source](https://github.com/iacstack/iac-stack-controller/tree/441065d5efef9e6b9236f6c97954dec6258b4d0a). They propose no changes to that release. Keep every proposed capability unavailable until a published contract and negative tests exist.

## 1. Delegated manual retry

**Problem and evidence.** [RFC-005 §9](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-005-change-windows.md#9-retry-manual-seguro-e-delegável) describes a proposal. The published APIs expose a coalescing check slot and independent RunRequests. Neither identifies a request to retry a failed attempt. Broad stack patch access is unsuitable for delegation.

**Motivation and value.** Operators need to recover a known technical failure without replaying unverified effects, skipping a change window or replacing the original inputs.

**Alternative today.** Inspect retained evidence and escalate to the platform owner. The portal does not set the administrative annotation or reinterpret a run as a retry.

**Proposal, impact and compatibility.** Evaluate a controller-owned immutable retry resource and CLI using stack UID, execution identity, eligible terminal result, intent digest, target authorization, stable event ID and explicit acknowledgement. Reuse existing scheduling, approval and claim. Add a distinct RBAC permission and discovery signal. Older clusters stay read-only for retries.

**Risk.** Duplicate effects after uncertain closure, stale approvals or policy bypass. Require the RFC's R01–R09 suite before exposing it.

## 2. Retained attempt identity

**Problem and evidence.** [Execution status](https://github.com/iacstack/iac-stack-controller/blob/v0.5.0/docs/iacstack-execution-contract.md) describes the current attempt. On switching from the Day-2 request to the slot, the previous Workflow remained present but its controller-specific result, trigger, policy details and sequence were not universally available from Argo. A deleted automatic Workflow can leave no retained attempt.

**Motivation and value.** An auditor should be able to tell executor success from verified convergence and identify retries after retention changes.

**Alternative today.** Correlate retained Workflow UID, individual request and current status, label missing fields unknown and use existing audited archives separately.

**Proposal, impact and compatibility.** Evaluate a bounded, versioned execution receipt or export in the controller and CLI with immutable attempt, stack, Workflow and request identifiers, trigger, resolved revision, times, policy identity and technical outcome. Keep the wire format additive and optional. Reuse an existing archive before introducing storage.

**Risk.** Unbounded API objects, disclosed inputs and incorrect attribution. Exclude payloads, actors from untrusted metadata and state. Test recreation, TTL and partial data.

## 3. Machine-readable runtime capabilities and review integrity

**Problem and evidence.** The [run contract](https://github.com/iacstack/iac-stack-controller/blob/v0.5.0/docs/run-request-api.md) requires a compatible authorization-enabled runner. The [managed gate](https://github.com/iacstack/iac-stack-controller/blob/v0.5.0/internal/execution/approval.go) identifies an artifact and plan ID. It does not publish a separate digest of the sanitized preview. CRD discovery cannot prove runner behavior or the initial fidelity of review bytes.

**Motivation and value.** Safer upgrades and fewer per-alias assumptions. A reviewer should be able to verify that the originally published summary corresponds to the approved saved plan.

**Alternative today.** Fail closed on runtime mismatch. Require operator attestations, immutable private publication and a second artifact read before submission. The workflow still verifies the saved plan.

**Proposal, impact and compatibility.** Evaluate an additive capabilities report by integration alias and optional type, size and digest metadata from the trusted producer. Keep existing envelopes valid. Extend the CLI and runner before relying on new fields in the portal. Policy Gate stays optional.

**Risk.** Stale declarations, rollout skew and unverifiable integrity if the producer is not trusted. Bind the declaration to the active revision and test rolling upgrades.

## Release work in this repository

Complete dual human approval and rejection trials, external onboarding, enterprise identity and host-portal upgrade checks, review dependency findings and validate package names with David. See [qualification](docs/qualification.md). No release automation is enabled.

After both npm packages are actually public, verify install from a clean supported app, Apache-2.0 attribution, repository links, screenshots and frontend/backend documentation. With separate maintainer authorization, follow [Backstage Add to Directory](https://backstage.io/docs/plugins/add-to-directory/). Prepare one entry under `microsite/data/plugins/iacstack.yaml` in an upstream contribution. Include title, author, URL, one category, concise description, documentation, frontend npm name, date and only licensed icons. Run the upstream verification script and request review. No upstream submission is part of this integration.
