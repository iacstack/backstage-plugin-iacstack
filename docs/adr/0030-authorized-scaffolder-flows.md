# ADR 0030 — Bind an authorized Scaffolder workflow to a tracked destination

**Accepted · 2026-12-31 · Architecture decision for 0.5.0**

## Context

[ADR 0025](0025-host-publishers.md) requires a host writer and independent reader because partial writes, a branch, a URL or a successful task cannot prove creation of a specific review containing the approved bytes. Some installations already have a governed Scaffolder template that opens a review. Requiring them to implement another provider pair prevents reuse of that workflow. Letting a requester select an action or redirect credentials would bypass the delivery boundary.

## Decision

Keep one plugin and one review experience. The platform chooses exactly one route per tracked catalog destination. Preserve the optional GitHub pull request and GitLab merge request recipes and the existing registered v1 contract with independent verification. Add an opt-in `scaffolder-flow/v1` route for an existing authorized template on any compatible host, including those same providers. Never fall back between routes.

The backend regenerates the exact files, checks source integrity, verifies the reviewed binding and reserves the request, names and paths before a single delegated dispatch. Reject ambiguous grants, changed inputs and expired or absent controls. The host must enforce immutable execution, fixed target, protected independent review, write-time authorization and replay prevention. The plugin cannot add these controls to an ungoverned template. Credentials and the provider operation stay in the host.

Record **creation reported by the workflow** only from the authenticated, correlated task's single resolved completion with the configured positive typed result. An optional safe link is independent of that decision. This receipt attests the input sent and the host's declaration. Independently proving remote bytes, base, review state or delivery still requires separate evidence. Unknown effects retain their reservations. Never repeat a write to recover a response.

A review decision belongs to its head. Plan authorization belongs to the current Controller attempt. Merge and sync are optional separate observations. Independently attributed Controller evidence may advance execution with neither signal. Exact request access, object, content, admission identity and runtime checks still apply.

## Consequences

Partially supersedes [0025](0025-host-publishers.md), [0002](0002-gitops-proposals.md), [0014](0014-proposal-observations.md) and [0019](0019-request-receipts.md) only for the required template identity and independent destination readback of a workflow creation receipt. Preserve [catalog integrity](0022-preloaded-catalog.md), [current authorization](0023-request-scope.md), [durable reservations](0024-delivery-journal.md), existing direct delivery, version boundaries and independent plan authority. Existing proof formats retain their original meaning.

See the [configuration and validation contract](../scaffolder-flows.md). Acceptance of this decision does not qualify any host or provider.
