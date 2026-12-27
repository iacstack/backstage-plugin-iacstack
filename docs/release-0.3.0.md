# IaC Stack for Backstage v0.3.0

Build a Golden Path from independently versioned modules. Connect public outputs to later inputs in Studio and let each squad review the generated manifests before submitting a Git proposal.

## What's included

- Select English or Brazilian Portuguese in the plugin header. Search the responsive catalog, inspect dependencies in Studio and review the proposed resources before expanding YAML. The plugin leaves authored catalog content and Git manifests unchanged when switching languages.
- Define a list of choices on any supported scalar input. Optionally select a default. The standalone and Golden Path forms pass the selected literal directly to the module. See the [field example](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.3.0/docs/catalog.md#portal-language-and-single-choice-inputs).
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

**Validated against Controller v0.8.5 code.** The three rendered manifests exercised `inputRefs`, `outputs`, `executionData` and `reconciliation.mode: Continuous` in memory at [commit 3234ab1](https://github.com/iacstack/iac-stack-controller/tree/3234ab12ce710f58af09a306e59cb2697152bfac). The [published CRD](https://github.com/iacstack/iac-stack-controller/blob/v0.8.5/config/crd/iacstack.yaml#L97-L137) supports native JSON inputs, including integer `listen_port: 80`. The Go tests checked typed values, incomplete and stale publication blocking, provenance, approval logic, retention and reverse destroy order.

The example uses `Retain`. With `Destroy`, finish `web-nginx` before `web-ec2`, then remove `web-vpc`. Keep the EC2 instance, network and output declarations intact through the playbook teardown. The Controller restores the consumer's last successfully applied inputs from `status.lastEffectiveIntent` without fetching new producer values.

Local checks included Node 24.15.0, 147 Node tests, a compiled HTTP test, Chrome fixtures, Backstage navigation and history, lint, build, release guards, archive verification and 27 selected Go tests. Browser and Controller checks used local fixtures. The portal browser tests cover language switching, choice validation, request and review at 360, 390 and 430 pixels, YAML equality and simulated Scaffolder submission. The updated frontend and backend require a new main build, Kind qualification and release approval for the new hashes.

**Next step — real-cluster E2E qualification.** Verify Git review, synchronization, plan approval, AWS provisioning, Ansible connectivity and configuration, recovery and teardown. Independent host installation, upgrade and rollback are also pending. The automated Kind lane covers the pinned legacy runtime. Keep native adoption in an isolated environment until the live workflow passes.

## Dependency audit

The development host now uses React Router 7.18.8 to address [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87). The plugin uses the Backstage navigation APIs and no longer requires Router 6 directly. Some Backstage packages still declare 6.x peers. Check the consuming app's own router and adapter before rollout. Installing these packages does not update that app's router.

The full lockfile audit reported 27 moderate and one low entry. With development dependencies omitted, eight moderate entries remained through [PrismJS](https://github.com/advisories/GHSA-x7hr-w5r2-h6wg) and [UUID](https://github.com/advisories/GHSA-w5hq-g745-h8pq). See the [dependency review](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.3.0/CHANGELOG.md#dependency-review). Neither audit reported a high or critical finding. No forced upgrades or audit exclusions were applied.
