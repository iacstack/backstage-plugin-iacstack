# Contract questions for David

These observations distinguish the [v0.5.0 release](https://github.com/iacstack/iac-stack-controller/tree/441065d5efef9e6b9236f6c97954dec6258b4d0a) from [development at af0d649](https://github.com/iacstack/iac-stack-controller/tree/af0d649836f501a9d2e931a20eec309da84dc689). No changes to that release are proposed. Keep experimental capabilities out of production.

## Next plugin version · Topology node labels

**Observation.** In [v0.1.0 Topology](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/plugins/frontend/src/Portal.tsx), a node can display `DriftDetected · Drift Detected`. Repeating the same observation makes a crowded dependency map harder to scan.

**Proposed display change.** Show `Drift Detected` once when the reason and drift status convey the same fact. Keep a distinct reason alongside the drift status when it adds information. Until then, the full reason remains visible on the node. Keep this change local to the Topology presentation and preserve raw values, unknown states, API contracts and other views.

**Acceptance checks for implementation.** Add a unit test for the equivalent pair, a distinct reason and unknown drift. Verify a rendered map with those cases at desktop and narrow widths. Check that the equivalent text occurs once and that no distinct diagnostic is hidden. This item is planned for a future version and leaves v0.1.0 unchanged.

## Next plugin version · Portal heading

The v0.1.0 landing page gives `Fleet Overview` the most prominent position. This makes it harder to identify the plugin when opening the page from a deep link or seeing a cropped view.

Pair the official logo with `IaC Stack` as the primary heading. Use a smaller `Infrastructure Operations` subtitle, shortened to `Operations` if space is limited. Reserve `Fleet Overview` for a secondary view or tab name if needed. Keep the change inside the plugin content area and retain Backstage navigation, theme and global branding.

Check both light and dark themes at desktop and mobile widths, including zoom, contrast, heading hierarchy and accessible logo treatment. Ensure screen readers announce the product name once and the header leaves the fleet controls easy to reach.

## Next plugin version · Fleet connection status

[Portal.tsx](plugins/frontend/src/Portal.tsx) renders one status chip per cluster and namespace while showing only the cluster name. Two accessible namespaces can look like two connections. A failure in just one namespace is difficult to locate.

Group chips by cluster and expose the namespace list with each scope's status and any partial results. Show a mixed or incomplete state whenever some scopes fail or return partial data. Keep `Forbidden` and `Unavailable` distinguishable and preserve successful rows. Until then, use the per-scope details to investigate access and connection failures.

Test two healthy namespaces, mixed success and denial, partial responses, an unavailable cluster, multiple clusters and recovery after refresh. Verify that one healthy namespace cannot make the entire cluster appear healthy. Keep existing authorization boundaries, API data and namespace filters.

## Next plugin version · Execution steps and evidence

[Operations.tsx](plugins/frontend/src/Operations.tsx) lists the nodes returned by [evidence.ts](plugins/backend/src/evidence.ts), including structural Argo `Steps` and `StepGroup` nodes. These rows make it harder to find actionable steps or associate logs with their source.

Show executable steps and approval checkpoints by default. Keep the complete node tree available in an accessible expandable view, including structural failures and unknown node types. Surface failures even when details are collapsed. Place authorized logs and artifacts directly under the selected step. Retain all existing redaction, truncation, authorization and attempt checks.

Test nested groups, suspended approvals, repeated names across attempts, denied evidence, keyboard navigation and narrow layouts. Switching steps or attempts must clear stale evidence and ignore late responses. Preserve the controller's zero-based attempt numbers, including the initial attempt `0`. Both refinements are presentation work for a future version.

## 1. Delegated manual retry

**Status and evidence.** The original v0.5.0 gap is addressed in [controller development](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/docs/design/rfc-005-007-development.md). The portal now implements its immutable request and readback in a [pinned test profile](docs/retry.md). The published baseline still lacks this API.

**Motivation and value.** Operators need to recover a known technical failure without replaying unverified effects, skipping a change window or replacing the original inputs.

**Alternative today.** Inspect retained evidence and escalate to the platform owner. The portal does not set the administrative annotation or reinterpret a run as a retry.

**Proposal, impact and compatibility.** Revalidate the existing resource, CLI, original attempt binding, Go snapshot encoding and closure diagnostics against the joint candidate. Keep the release allowlist unchanged until qualification. At this SHA the CLI status execution view exposes sequence, workflow UID and eligibility, while attempt and terminal reason come from Kubernetes. Recheck the final CLI shape before claiming full parity. No second retry API is needed.

**Risk.** Duplicate effects after uncertain closure, stale approvals or policy bypass. Require the RFC's R01–R09 suite before exposing it.

## 2. Retained attempt identity

**Future evolution.** Revisit after RFC-008 settles. No persistent history service or new retention fields are assumed by this candidate.

**Problem and evidence.** [Execution status](https://github.com/iacstack/iac-stack-controller/blob/v0.5.0/docs/iacstack-execution-contract.md) describes the current attempt. On switching from the Day-2 request to the slot, the previous Workflow remained present but its controller-specific result, trigger, policy details and sequence were not universally available from Argo. A deleted automatic Workflow can leave no retained attempt.

**Motivation and value.** An auditor should be able to tell executor success from verified convergence and identify retries after retention changes.

**Alternative today.** Correlate retained Workflow UID, individual request and current status, label missing fields unknown and use existing audited archives separately.

**Proposal, impact and compatibility.** Evaluate a bounded, versioned execution receipt or export in the controller and CLI with immutable attempt, stack, Workflow and request identifiers, trigger, resolved revision, times, policy identity and technical outcome. Keep the wire format additive and optional. Reuse an existing archive before introducing storage.

**Risk.** Unbounded API objects, disclosed inputs and incorrect attribution. Exclude payloads, actors from untrusted metadata and state. Test recreation, TTL and partial data.

## 3. Machine-readable runtime capabilities and review integrity

**Future evolution.** Recheck the controller's in-progress capability and uncertainty projections at the agreed SHA. The test profile only trusts the explicit image attestation plus live deployment, discovery and execution fields.

**Problem and evidence.** The [run contract](https://github.com/iacstack/iac-stack-controller/blob/v0.5.0/docs/run-request-api.md) requires a compatible authorization-enabled runner. The [managed gate](https://github.com/iacstack/iac-stack-controller/blob/v0.5.0/internal/execution/approval.go) identifies an artifact and plan ID. It does not publish a separate digest of the sanitized preview. CRD discovery cannot prove runner behavior or the initial fidelity of review bytes.

**Motivation and value.** Safer upgrades and fewer per-alias assumptions. A reviewer should be able to verify that the originally published summary corresponds to the approved saved plan.

**Alternative today.** Fail closed on runtime mismatch. Require operator attestations, immutable private publication and a second artifact read before submission. The workflow still verifies the saved plan.

**Proposal, impact and compatibility.** Evaluate an additive capabilities report by integration alias and optional type, size and digest metadata from the trusted producer. Keep existing envelopes valid. Extend the CLI and runner before relying on new fields in the portal. Policy Gate stays optional.

**Risk.** Stale declarations, rollout skew and unverifiable integrity if the producer is not trusted. Bind the declaration to the active revision and test rolling upgrades.

## Release work in this repository

The [Golden Path Builder](docs/golden-paths.md) covers the RFC-004 composition extension. Before joint promotion, validate the host Scaffolder task queue, protected review and explicit commit publication with two independent real users. Verify existing operations and GitOps proposals against the final controller SHA before extending the release mapping. Keep v0.5.0 compatibility and the separate development retry gate.

Complete dual human approval and rejection trials, external onboarding, enterprise identity and host-portal upgrade checks, review dependency findings and validate package names with David. See [qualification](docs/qualification.md). No release automation is enabled.

After both npm packages are actually public, verify install from a clean supported app, Apache-2.0 attribution, repository links, screenshots and frontend/backend documentation. With separate maintainer authorization, follow [Backstage Add to Directory](https://backstage.io/docs/plugins/add-to-directory/). Prepare one entry under `microsite/data/plugins/iacstack.yaml` in an upstream contribution. Include title, author, URL, one category, concise description, documentation, frontend npm name, date and only licensed icons. Run the upstream verification script and request review. No upstream submission is part of this integration.

## CLI and API retry trace

**Finding.** In the [pinned CLI status projection](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/internal/cli/status.go), `execution.attempt` is absent. After both Kind retries, CLI and API agreed on the new UID, sequence 2, closure and blocked reason. Stack execution and retry record both reported attempt 1 via the Kubernetes API.

**Impact and option for David.** Operators comparing status JSON with the portal can verify the UID but cannot use that field to confirm the attempt. The portal already reads the authoritative API. Document this difference or consider an optional attempt number in CLI JSON for direct comparisons. Preserve absent versus zero and check existing consumers before changing the output schema. No controller, CRD or CLI change is required for this release.
