# RFC — Trusted publication and independent Git observation

[ADR 0030](../adr/0030-authorized-scaffolder-flows.md) introduces a separate [workflow receipt](../scaffolder-flows.md) for explicitly configured consumption destinations. The independent reader and writer requirements below continue for the registered contract.

**Accepted design · IaC Stack for Backstage 0.5.0 · 2026-12-30 UTC**

[Current contract](https://github.com/iacstack/backstage-plugin-iacstack/blob/2e4bdd2b914945a05d9ff118677da51cb0d43c58/docs/scm.md) · [ADR 0025](../adr/0025-host-publishers.md) · [Request lifecycle](rfc-request-access.md)

## Ownership and installation

The portal owns intent, policy, deterministic preview, delivery attribution and safe display. Scaffolder owns Git transport. The host owns credentials, approved integrations and trusted code registration. The organization owns protected review, merge checks and GitOps synchronization. Controller owns admission results and execution. A registered integration alone cannot prove that review creation, recovery and complete history reads are safe.

Keep the existing frontend and backend archives, backend root and `./scaffolder` entry points and protected templates. Split the present `scm.ts` responsibilities into provider-independent contracts for publication, immutable source reads, review observation and link construction. Move provider decisions out of access, libraries, blueprint, golden, catalog, proposals and trace. A host without a Git destination can use a reviewed preloaded catalog and direct delivery with no Git provider dependency.

1. In backend startup wiring, supply the IaC Stack backend with a read-only registry and the Scaffolder module with the authorized writer factories and the required preview readers. Use exported module factories with immutable startup registrations. Both resolve the same reviewed configuration revision. Reject duplicate IDs, version mismatch, mismatched bindings across services and unresolved registrations before a write. No arbitrary package names in configuration. Never expose writer credentials to the read broker.
2. Offer optional, explicitly imported host bindings for existing GitHub/GitLab installations using the official Backstage module factories and host SCM integrations. Isolate the existing provider guards here. Keep provider SDKs and action packages out of mandatory dependencies and imports of the core. Use optional, tested peer ranges for bindings, isolated flat distribution files and a documented host import recipe. Preserve the two-archive guard. No requirement for a site to author an IaC Stack provider plugin. An existing organization action may instead be passed directly as a trusted factory with its independently registered reader. A custom Gitea implementation is an optional lab example only.
3. In `@backstage/plugin-scaffolder-node@2.0.0`, the public Scaffolder extension exposes `addActions`. Do not depend on enumerating or dynamically dispatching registered actions by ID. Register `iacstack:propose` and `iacstack:golden` as today. Use the host-supplied factory inside the trusted action with an isolated workspace, constrained action context and allowlisted outputs. Keep host authorization, task identity, cancellation, audit and dry-run restrictions. A host policy that requires a caller token and cannot honor this model disables this binding. Do not grant generic write actions to squad templates.
4. Treat source and delivery independently. A catalog source needs exact revision and path reads, release resolution and, if enabled, complete protected snapshot and owner approval verification. A preloaded source keeps its external package digest and expiry. A destination needs protected proposal creation and independent readback. Lack of a snapshot capability must not silently relax catalog trust or block an unrelated, valid preloaded source.

### Proposed host configuration

Illustrative shape for a Git destination, provisioned by an administrator. All values below are examples. The repository key resolves exclusively in host configuration. The form submits an opaque authorized destination selection.

```yaml
id: shared-test
delivery: git
cluster: test
namespace: example
root: infra
publishing:
  contract: v1
  repositoryKey: reviewed-infra
  protectedBase: main
  writer: standard-review
  reader: verified-review
  bindingRevision: config-v3
```

The binding fixes canonical integration origin, repository identity, protected ref, permitted roots, operation class, allowed template and action, path/name policy, trusted review URL builder and provider constraints. A reader is registered independently against the same canonical subject. Configuration edits invalidate unconsumed previews. Persist a durable binding fingerprint on new deliveries and retain approved historical read mappings. Disabling a writer must not redirect old receipts to its replacement.

## Version 1 contract

These are proposed internal types, independent of provider SDK shapes. Validate all fields with strict bounded schemas at every boundary. Resolve handles on the server.

| Operation | Inputs | Output and required behavior |
| --- | --- | --- |
| `describe(binding)` | Reviewed host mapping | Contract version, repository identity and capabilities for immutable reads, create-only review, full diff, review state, independent approval evidence and correlation recovery. Missing required capability disables that operation. |
| `readSource(binding, revision, path)` | Exact pinned source and approved path | Regular file bytes with verified identity and bounded size. Validate source and module pins separately. |
| `prepare(binding, paths)` | Authorized destination and deterministic file set | Exact base commit, normalized reserved paths and conflicts. Confirm again immediately before publication. |
| `publish(change, context)` | Frozen change, delegated initiating user, task ID, correlation key and abort signal | One create-only branch and PR/MR. Return a candidate receipt or a typed refusal, conflict or unknown outcome. Never update an existing branch, fork, push base, merge, enable auto-merge or retry an uncertain mutation. |
| `find(binding, correlation)` | Exact task, change fingerprint and deterministic branch | Zero, one or ambiguous authorized candidates. Recover through reads only. A zero result after timeout cannot establish absence of a write. |
| `observe(binding, reviewId, expected)` | Independently resolved repository, review key and immutable expected change | Verified identities, complete diff and content, current review state, authorized canonical link, trusted reviewer evidence, merge commit when proved, source and observation times. Never trust the writer's stated success. |

**Frozen change.** Bind contract and configuration revisions, canonical actor, tenant, grant and destination, operation, template and publication pins, request correlation, base ref and commit, generated branch, sorted regular paths, bytes and SHA-256 digests. For authoring, allow only new versioned definition paths. For consumption allow only reviewed infrastructure paths. Derive all names on the server. Use a deterministic branch and durable correlation for the same logical submission. Regenerate and compare bytes, protected base, binding and input stamp under the current initiating identity before opening the isolated workspace. Require the existing explicit preview. The ticket is bound before the Scaffolder task exists. Bind its task ID once at reservation. Legacy untracked tasks use the validated task identity and frozen proposal binding. No caller-supplied action, secret, arbitrary ref, branch, script, path or review URL.

**Receipt v1.** Associate version, request or legacy correlation, task, binding ID and revision, immutable repository ID, base ref/SHA, head ref/SHA, review kind and opaque ID, canonical review URL, creation time and ordered path/digest set. The trusted backend derives the actor, grant and destination from the reservation. Constrain IDs, times, counts, digest formats and output size. Persist only authorized canonical identifiers, hashes and delivery events. Reconstruct URLs from trusted roots and compare them with the receipt when presenting a link. Keep the old bounded proof decoder for old tasks. If a new receipt exceeds the task output bound, return a versioned reference to a verified journal proof for tracked requests, or refuse the unsupported request before writing. Never truncate proof.

## Verification, recovery and sequence

1. Authenticate the user and the acting Scaffolder service. Confirm the exact task, initiating user, trusted template, step and request. Recheck Catalog membership, host permissions, policy revision, destination, inventory, preview and runtime. Reserve before effects. An existing reservation can only yield an authorized lookup.
2. In the host binding enforce fresh collision checks, exclusive branch creation, a single expected parent, and exact file content before review creation. Preserve the existing guarded GitHub write restrictions and GitLab create-only checks. Prevent implicit checkpoint replay after an ambiguous effect. If a native handler cannot enforce this behavior, disable that binding until a conforming host action is available.
3. The read broker independently obtains the remote review and commits. Match repository, actor/task correlation, protected target, head, exact parent/base, file count, regular modes and bytes for the entire diff. Reject extra, missing, rewritten, truncated or ambiguous evidence. Check current refs again. Never accept just a URL, success event, changed label or actor text. The task may finish before verification. Show an unconfirmed proposal until verified.
4. On each permitted refresh reauthorize and recheck the review. Distinguish open, rejected, closed without merge, changed, merged, unavailable and unknown. Require protected independent review evidence for claims about reviewer approval. Require effective reviewed bytes at the merged revision and matching revision history, including explicit validation of a squash or rebase strategy. Unsupported history stays unverified. Keep current-head review and collision checks on the protected branch under organizational control.
5. Correlate the exact merged revision to trusted sync evidence including application identity, destination and resources. If no trusted observer exists, display unknown. Never infer sync from merge or from a same-name object. Only observed admission and authoritative Controller evidence advance the runtime view.
6. On lost response, read the journal, verified task and remote candidate by deterministic correlation. A single exact match can be attached using a conditional transition and audited replay of the **receipt**. Conflicts, orphan branches and ambiguous or unavailable evidence remain blocked for the repository owner. No automatic second PR, deletion or change of transport. A GET never starts a write. Use the internal trusted delivery reconciliation path for receipt repair.

## Migration and validation

Inventory active integrations, approved sources and scopes, default GitHub behavior, protected refs, host credential restrictions, historical task proofs and destination hashes. Supply a deterministic translation of existing settings into explicit reviewed host bindings. Keep the existing registration entry points as compatibility shims for configured supported peers. Where a host must add peers or register factories, provide a preflight diagnostic and migration recipe before enabling writes. Do not silently replace provider defaults, trust, repository identity or receipt scope. Retain the legacy `boundary` hash lookup separately from the new binding. Refuse an unmapped or conflicting history association. Freeze writes, drain tasks, compare old and new previews, switch the paired modules and invalidate stale confirmations. Keep read-only compatibility for old receipts on rollback.

Demonstrate the same protected template with real GitHub PR, GitLab MR and separately registered host action using the same plugin archive hashes. Exercise ordinary manifests and a single Composition, independent approval, rejection, merged sync and uncertain responses. Compare a clean host without optional peers and a host with each qualified integration. An SDK, checkpoint or handler revision change requires new evidence. No provider support is established by this proposal.
