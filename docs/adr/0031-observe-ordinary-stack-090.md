# ADR 0031 — Observe an ordinary stack for an attributed Git request on Controller I6

**Accepted · 2026-12-31 · Backstage 0.5 development**

## Context

A [workflow receipt](0030-authorized-scaffolder-flows.md) records what the authorized template reported. The squad needs to see how the admitted stack progresses. The [operational profiles](0026-controller-capabilities.md) also select commands. Broadening their version list would enable unrelated operations. The experimental Composition reader has different authority and admission rules. Keeping only the receipt remains the safe behavior whenever installation or attribution evidence is missing.

## Decision

Add an opt-in, short-lived backend observation profile for ordinary stacks delivered by a tracked Scaffolder Git flow. Restrict it to the [I6 source revision](https://github.com/iacstack/iac-stack-controller/tree/81e31b07149e99becf37a5012faa8b7c2860ff6c) on an isolated Kind installation. Use the same internal reader for request detail and per-resource refresh. Require the original installation, approved artifacts and integration, a healthy deployment, dual discovery, a current published lease, the exact admitted bytes and object, and a matching first GitOps attempt. Check the raw spec before interpreting compatible aliases. Require current authority and named access under the individual Kubernetes identity.

Keep merge and synchronization evidence optional. Validate an integrated head and its content separately when supplied. Conflicting evidence prevents positive attribution. The [Controller owns plan decisions](0027-governed-intent-and-review.md). For a governed change require delivery of the approved decision, technical authorization, the corresponding claim and a confirmed verified result. An independent observer must verify the functional effect.

## Consequences

Preserve [request boundaries](0023-request-scope.md), [durable reservations](0024-delivery-journal.md), historical receipts, request payloads and all existing version selectors. Store a digest in the existing optional flow record. No table change or retroactive attribution. Disabling observation keeps existing receipts and never resubmits or compensates work.

History remains disabled in I6. Never rebuild it or expose plan contents, outputs, secrets or claims. No new endpoint, catalog runtime, Composition transport, approval, retry or apply. This decision does not qualify an installation, provider or release. See the [operator test procedure](../ordinary-stack-lab.md).
