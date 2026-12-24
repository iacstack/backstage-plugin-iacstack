# IaC Stack Backstage contributor entry point

This repository owns the optional TypeScript Backstage frontend, backend and trusted Scaffolder extension. It does not own execution, controller reconciliation, state, technical authorization or GitOps synchronization.

Read [architecture](docs/architecture.md), [CI/CD](docs/ci-cd.md), [qualification](docs/qualification-runbook.md), [roadmap](ROADMAP.md), [installation/security](docs/install.md), the [catalog contract](docs/catalog.md), [SCM](docs/scm.md), [runtime/retry](docs/retry.md) and the [controller integration RFC](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md) first. Consult the [accepted ADR index](docs/adr/README.md), and do not rewrite decisions silently.

## Maintainer workflow

- Triage: accept GitHub issues or direct feature requests, assess product fit and retain rejected/deferred items.
- Design: review contracts/ADRs, define scope and tests; record architecture decisions in product ADRs. Obtain human G1 approval before implementation.
- Implement: independently scoped development branch and fast checks.
- Qualify release: test the reviewed candidate and exact controller/runtime/runner/CLI artifacts, with evidence per case. Never weaken compatibility or tests to achieve green.
- Document: check onboarding, examples, architecture, release notes and cross-links; distinguish observed and pending.
- Publish: prepare the exact reviewed main candidate in Actions, verify qualification and archive receipt, then obtain explicit G2 before tag/publish. Promote the same artifact bytes only; no local build publication, PAT or raw logs in public evidence.
- Improve: propose improvements from reports; no automatic instruction edits, obtain G3 approval.

## Boundaries

No direct apply, mutable Stack spec/status, executor control, browser cluster credentials or secret resolution. Authenticate and authorize each operation against explicit scope, mapped Kubernetes identity and RBAC. Git remains authoritative; use trusted proposals and independent review. No automatic merges. v0.2 targets controller v0.6.0 exclusively; v0.3 dynamic output bindings remain deferred. Do not change controller or other product repositories to accommodate the plugin.

Fast checks: [CI entry point](docs/ci-cd.md), including lint, Node tests, one build, exact archive checks, browser fixture, audit, workflow/lab syntax and the offline release guard tests. Release uses the main CI staged artifact; Kind with that exact candidate reuses its distribution files and does not rebuild. EKS and real-provider/host tests need separately authorized sandboxes. Never dispatch cloud or promote workflows without permission, nor claim missing evidence as a pass.
