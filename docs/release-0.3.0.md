# IaC Stack for Backstage v0.3.0

Build a Golden Path from independently versioned modules. Connect public outputs to later inputs in Studio and let each squad review the generated manifests before submitting a Git proposal.

## What's included

- Operations, Golden Path Studio, Infrastructure Catalog and Change Review use separate permission scopes. Catalog authors can work without cluster access. Squads choose among authorized GitOps destinations.
- Native offerings preserve JSON values. The Builder validates direct dependencies, declared output types and input ownership. It writes `dependsOn`, `outputs` and `inputRefs` using final stack names. The Controller resolves values at execution time.
- Authorized operators can inspect output validity and provenance separately from execution metadata. The native readers also cover check receipts, typed overrides, frozen Argo registrations and explicitly published Tekton review evidence.

Try the [VPC → EC2 → Ansible walkthrough](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.3.0/docs/golden-path-085.md). Its example Git origins and deployment hashes are illustrative.

## Install and upgrade

Use the matching frontend and backend `0.3.0` archives from this release. Verify `SHA256SUMS` before installing. Keep the previous pair, host configuration and catalog pins for rollback. Follow the [installation guide](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.3.0/docs/install.md) and [catalog migration guide](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.3.0/docs/central-catalog.md#migration).

- Central catalogs send explicitly declared inputs. Check workflows that relied on implicit `service`, `environment` or `owner`. Publish reviewed new definitions when switching from legacy strings to native values.
- Public output composition requires [Controller v0.8.5](https://github.com/iacstack/iac-stack-controller/releases/tag/v0.8.5), compatible CRDs and runners, verified destination pins and `ControllerClaimV1`. Configure public result collection in each producer. Keep secrets out of outputs and execution metadata.
- Earlier catalog versions keep their encoders. The pinned legacy operations lane uses v0.6.0. Native v0.8.0 targets do not enable output composition. The administrative runtime matrix and target grants require separate verification.

## Validation and limits

Local development checks passed with Node 24.15.0, 144 Node tests, an additional compiled HTTP test, two Chrome fixtures, lint, build, release guards and archive verification. The browser test selected VPC, EC2 and NGINX, checked typed choices, renamed a source and simulated the squad form. The three rendered manifests passed the in-memory integration test against Controller commit `3234ab12ce710f58af09a306e59cb2697152bfac`. The 27 selected Go tests covered composition, incomplete and stale output blocking, approvals and destroy snapshots.

The automated Kind lane exercises the legacy pinned runtime. Its scope excludes live native infrastructure. Independent host installation and rollback, live provider reviews, GitOps synchronization, AWS provisioning, Ansible connectivity and real teardown remain to be qualified. Use an isolated environment for adoption. The example uses `Retain`.

The runtime dependency audit reported eight moderate findings through PrismJS and UUID. The full development audit also flagged React Router 6.30.6 at high severity. The host supplies the router peer and must assess its installed version before rollout. The package pair does not bundle the development router. No forced dependency upgrades or audit exclusions were applied.
