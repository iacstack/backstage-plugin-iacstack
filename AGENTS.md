# IaC Stack Backstage contributor entry point

This repository owns the optional TypeScript Backstage frontend, backend and trusted Scaffolder extension. It does not own execution, controller reconciliation, state, technical authorization or GitOps synchronization.

Read [architecture](docs/architecture.md), [CI/CD and qualification](docs/qualification-runbook.md), [roadmap](ROADMAP.md), [installation/security](docs/install.md), the [catalog contract](docs/catalog.md), [SCM](docs/scm.md), [runtime/retry](docs/retry.md) and the [controller integration RFC](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md) first. The retrospective ADR index is proposed in [ADR PR #10](https://github.com/iacstack/backstage-plugin-iacstack/pull/10); consult the accepted records once merged and do not rewrite them silently.

## Maintainer workflow

- Qualify: accept GitHub issues or direct feature requests, assess product fit and retain rejected/deferred items.
- Design: review contracts/ADRs, define scope and tests; record architecture decisions in product ADRs. Obtain human G1 approval before implementation.
- Implement: independently scoped development branch and fast checks.
- Qualify release: test the reviewed candidate and exact controller/runtime/runner/CLI artifacts, with evidence per case. Never weaken compatibility or tests to achieve green.
- Document: check onboarding, examples, architecture, release notes and cross-links; distinguish observed and pending.
- Publish: obtain explicit G2 approval before merge/tag/publish; no credentials or raw logs in public evidence.
- Improve: propose improvements from reports; no automatic instruction edits, obtain G3 approval.

## Boundaries

No direct apply, mutable Stack spec/status, executor control, browser cluster credentials or secret resolution. Authenticate and authorize each operation against explicit scope, mapped Kubernetes identity and RBAC. Git remains authoritative; use trusted proposals and independent review. No automatic merges. v0.2 targets controller v0.6.0 exclusively; v0.3 dynamic output bindings remain deferred. Do not change controller or other product repositories to accommodate the plugin.

Fast checks: `npm ci --ignore-scripts; npm run lint; npm test; npm run build; npm run packaging; npm audit --omit=dev --audit-level=high`. The runbook adds lab-script checks and isolated browser regression. Kind and EKS are explicit opt-in gates, with private sandbox only. Never dispatch EKS or release workflows without permission; keep known candidate pins until the official controller release is verified.
