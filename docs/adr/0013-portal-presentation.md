# ADR 0013 · Portal language and offering choices

Proposed for v0.3.0. The maintainer approved the implementation scope (G1). Qualification and promotion remain independent.

## Decision

Use the host page language as the initial preference and offer English and Brazilian Portuguese within IaC Stack. Store only the explicit language choice in browser preferences. Keep navigation, drafts, selected versions, approvals and review payloads independent of presentation. Preserve authored catalog content, identifiers, evidence, native values and Git bytes. Keep navigation and theme under the existing Backstage host.

Build discovery, request, review and the Studio graph from authorized data. Keep search paginated and resolve schemas only on selection. Keep the trusted preview and confirmation boundary. Derive the topology from declared edges, never from a provider name.

Reuse the existing typed schema enum and default in [ADR 0005](0005-versioned-offerings.md). The author can limit a field to distinct values and choose an optional default from the list. An exposed field uses a single selection. Forward the literal without a size table or a new translation layer. Operational overrides are separate authorizations. Reject invalid values again on the server.

## Verification

Exercise language switching within a draft and a preview, keyboard and small viewports, a required choice with and without a default, typed values, standalone and composed requests, and forged values. Keep the reviewed revision and stored manifests unchanged when only the locale changes.
