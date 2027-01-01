# Architecture decision records

Retrospective records documented on **2026-12-24**. The decision's status describes design approval, not release or certification. Accepted v0.2 decisions cite the design and candidate [PR #8](https://github.com/iacstack/backstage-plugin-iacstack/pull/8). [v0.2.0](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.2.0) is now published; [v0.1.0](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.1.0) remains the historical baseline in the earlier records. Consult [roadmap](../../ROADMAP.md), [installation](../install.md), [qualification](../qualification.md) and [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md) for details.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-backstage-client-boundary.md) | Native Backstage client, not an execution plane | Accepted |
| [0002](0002-gitops-proposals.md) | GitOps proposals through trusted Scaffolder actions | Accepted |
| [0003](0003-identity-operations.md) | Backend authorization and bound operational requests | Accepted |
| [0004](0004-evidence-and-topology.md) | Contract-backed operational evidence and declared topology | Accepted |
| [0005](0005-versioned-offerings.md) | Reusable versioned offerings and composed Golden Paths | Accepted |
| [0006](0006-runtime-qualification.md) | Version-specific runtime compatibility and release gates | Accepted |
| [0007](0007-dynamic-output-bindings.md) | Defer dynamic cross-stack output bindings | Deferred |
| [0008](0008-single-release-path.md) | Immutable GitHub Actions candidate and same-byte promotion | Accepted |
| [0009](0009-authorized-areas.md) | Authorized operations, studio, catalog and review areas | Proposed |
| [0010](0010-independent-catalog.md) | Independent Git catalogs and typed input boundary | Proposed |

For new architecture-affecting work, read relevant records and contracts during design. Create a Proposed record for a significant choice, obtain maintainer approval before marking Accepted, and verify adherence during qualification and documentation review. Keep implementation and promotion evidence separate. Preserve accepted history; when a decision changes, add a successor and link it from the superseded record instead of silently rewriting it. Do not include credentials, private evidence, or private approval records here.

- [ADR 0011 · native-offerings-and-runtime-matrix](0011-native-offerings-and-runtime-matrix.md) · Accepted

- [ADR 0012 · Native public outputs in Golden Paths](0012-public-output-composition.md) · Proposed for Controller 0.8.5.

- [ADR 0013 · Portal language and offering choices](0013-portal-presentation.md) · Proposed for v0.3.0.
- [ADR 0014 · Separate proposal receipts from observed delivery](0014-proposal-observations.md) · Accepted
- [ADR 0015 · Resolve reviewed catalog snapshots](0015-reviewed-catalog-snapshots.md) · Accepted
- [ADR 0016 · Authorize direct use and composition independently](0016-composition-audiences.md) · Accepted
- [ADR 0017 · Preserve typed native composition and review boundaries](0017-native-composition-compatibility.md) · Accepted
- [ADR 0018 · Scope language, vocabulary and appearance to the plugin](0018-plugin-presentation.md) · Accepted
- [ADR 0019 · Persist request receipts in the Backstage host](0019-request-receipts.md) · Accepted
- [ADR 0020 · Separate request ownership from current permissions](0020-request-ownership.md) · Accepted
- [ADR 0021 · Restrict initial intent creation to exclusive destinations](0021-intent-destinations.md) · Accepted
- [ADR 0022 · Verify preloaded catalog artifacts independently of delivery](0022-preloaded-catalog.md) · Accepted

- [ADR 0023 — Request-scoped access without fleet privileges](0023-request-scope.md) · Accepted

- [ADR 0024 — Durable registration and bounded delivery evidence](0024-delivery-journal.md) · Accepted

- [ADR 0025 — Host-bound publishers with independent review readback](0025-host-publishers.md) · Accepted

- [ADR 0026 — Versioned Controller capabilities and singular platform intent](0026-controller-capabilities.md) · Accepted

- [ADR 0027 — Exclusive parent creation and individual plan authority](0027-governed-intent-and-review.md) · Accepted

- [ADR 0028 — Host navigation and frontend compatibility](0028-host-navigation.md) · Accepted

- [ADR 0030 — Authorized Scaffolder workflows by destination](0030-authorized-scaffolder-flows.md) · Accepted

- [ADR 0031 — Observe an attributed ordinary stack on Controller I6](0031-observe-ordinary-stack-090.md) · Accepted

- [ADR 0032 — Observe Controller 0.9.1 during Backstage 0.5.0 qualification](0032-operational-status-091.md) · Accepted
