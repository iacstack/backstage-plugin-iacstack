# ADR 0014 · Separate proposal receipts from observed delivery

Accepted · 2026-12-29 · Design decision for [0.4.0](../design/backstage-0.4.0.md) · [Roadmap PR 17](https://github.com/iacstack/backstage-plugin-iacstack/pull/17)

## Context and alternatives

A static task message ages as Git changes. A second progress database would duplicate retention policy and could attribute one attempt to another.

## Decision

Keep the immutable action receipt in the host task. On demand, authenticate the viewer and independently verify the initiator, template, destination, head and file bytes. Report each observed stage with its own evidence. The publisher's service credentials alone grant no visibility.

## Consequences and validation

Retention and Git availability limit history. Test expired tasks, changed heads, revoked access, closed reviews and merged changes without matching sync evidence. Never resubmit on an uncertain response.

Related records · [0001](0001-backstage-client-boundary.md) · [0002](0002-gitops-proposals.md) · [0003](0003-identity-operations.md) · [0004](0004-evidence-and-topology.md) · [0009](0009-authorized-areas.md)

See [ADR 0019](0019-request-receipts.md) for the limited 0.4.0 extension. Existing installations retain this contract.

Partially superseded by [ADR 0030](0030-authorized-scaffolder-flows.md) for creation receipts from explicitly bound customer workflows. Existing proof requirements remain in force for earlier routes.
