# Changelog

## Unreleased · 0.5.0

- Choose a GitHub or GitLab recipe or an [authorized Scaffolder workflow](docs/scaffolder-flows.md) per tracked destination. Show the source of the PR or MR receipt, a validated link when available and independently observed execution.
- [Stop all old writers](docs/requests.md#host-migration) before upgrading the journal through `003_flow_receipts`, even if migrations are disabled. Reconcile requests before reopening.

- Use [host navigation](docs/adr/0028-host-navigation.md) for requests, proposals, templates and tasks. Preserve host paths and report missing bindings. Isolate Catalog integration and declare the frontend's public filter types. Strict consumer compatibility remains open.
- Register confirmed catalog orders before dispatch, reserve names across workers, track individual children and retain uncertain receipts. Read the [journal migration](docs/requests.md) before upgrading.
- Restrict scope groups by current Catalog membership and immutable UID. Keep the user's individual Kubernetes identity and independent plan decisions.
- Add keyboard confirmation, per-source status, stale and drift explanations, 12-second refresh, native binding diagnostics and verified review filters in English and Brazilian Portuguese.
- Separate host publisher and reader registration. GitHub and GitLab bindings now use [optional peers](docs/scm.md).
- Pin separate [0.8.5 and 0.8.7 profiles](docs/controller-profiles.md). Pin [I6 preparation](docs/lab.md#controller-i6-preparation) to Controller 81e31b0. The isolated lab reads the catalog, Composition and Outputs V2 with execution history disabled. The Request Journal retains delivery receipts. Official 0.9 support remains pending.
- Review the [installation and audit limits](docs/backstage-050.md) and [accepted ADRs](docs/adr/README.md). See the [candidate notes and remaining gaps](docs/release-0.5.0.md).

## v0.4.0

- Add [My Requests](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.4.0/docs/requests.md) for opted-in central catalogs, current group authorization, durable delivery receipts and an exclusive create-only intent destination for isolated evaluation.

- Follow central GitHub proposals from a trusted task and show independently verified delivery evidence.
- Opt into reviewed catalog refresh and independent direct and Golden Path audiences.
- Confirm typed suggestions, customize capability labels and choose among four local appearances.
- Add offline Controller contract checks. Controller 0.8.7 remains unqualified.

## v0.3.0

- Switch between English and Brazilian Portuguese without losing a draft. The responsive catalog separates Golden Paths from individual offerings. Studio shows declared input and output connections. Review summarizes resources and keeps YAML available on demand.
- Configure [single-choice fields](docs/catalog.md#portal-language-and-single-choice-inputs) with a validated list and optional default. The module receives the selected literal for standalone offerings and exposed Golden Path inputs.
- Compose native public outputs in Golden Path Studio using Controller v0.8.5. Preserve lists and objects, validate direct dependency bindings and project authorized publication state.
- Add version-specific native operation checks, typed requests, frozen inline Argo evidence and scoped Tekton review support. See [release notes and limitations](docs/release-0.3.0.md).
- Preserve JSON types such as `listen_port: 80`. Document `Retain`, reverse dependency blocking for `Destroy` and reuse of the consumer's last successful apply. The three example manifests were checked against Controller v0.8.5 code. Real-cluster Git review, approval, AWS and Ansible qualification is pending.

### Dependency review

- Fixed [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) in the development host by pinning React Router and React Router DOM to 7.18.8. The plugin uses Backstage navigation APIs and drops its direct Router 6 peer. Audit each consuming host separately.
- `npm audit --omit=dev` reported **eight moderate entries in the runtime tree**, including affected parent packages. Two upstream advisories account for them. Backstage Catalog and Core Components pull in the syntax highlighter, Refractor and [PrismJS 1.27.0](https://github.com/advisories/GHSA-x7hr-w5r2-h6wg). Material Table Core pulls in [UUID 3.4.0](https://github.com/advisories/GHSA-w5hq-g745-h8pq). Neither is a direct plugin dependency. Both audits passed the high/critical threshold. Track compatible upstream updates and recheck the host lockfile before rollout.

### Incorporated v0.2.6 work

- Incorporate all four areas from the v0.2.5 development checkpoint.
- Author centrally and use one version in multiple GitOps repositories. Grant access by explicit user or verified group plus host permission. Keep operational identity and cluster controls separate.
- Make classification metadata optional, validate naming patterns, separate trusted context from public fields and serialize only declared inputs. **Migration requires reviewing workflows that relied on implicit inputs.** See the [guide](docs/central-catalog.md#migration).

### Incorporated v0.2.5 work

- Separate Operations, Golden Path Studio, Infrastructure Catalog and Change Review using server-authorized scopes and linkable routes within one Backstage plugin.
- Show pending managed plans for explicit targets and reuse verified evidence, ticket requirements and the existing decision command.
- Filter approved source choices and optionally pin an engine identifier in the reviewed binding. Keep existing registry files readable. See the [upgrade notes](docs/areas.md).

## v0.2.0

Requires IaC Stack Controller v0.6.0. See [verified artifacts and qualification limits](docs/release-0.2.0.md).

- Add a searchable, versioned registry of offerings and Golden Paths with immutable source bindings, scoped form schemas, shared parameters and simulation. Edit an approved version through a new Git proposal. Keep earlier templates behind their configured mappings.
- Add scoped version badges and verified links for Git, Scaffolder, GitOps and Workflow evidence. Check proposal replay against the actual base, task and files.
- Group the fleet by cluster, support My Squad and clarify downstream status. Improve evidence placement, History locale, Governance fields and optional structured summaries.
- Require matching runtime capabilities and reviewed bytes for applicable managed operations. Qualify manual retry and attempt readback against the published controller.
- Keep dynamic output references out of this version. See [migration](docs/catalog.md#migration) and [installation](docs/install.md).

## v0.1.0 · Released

[First Backstage integration](docs/release-0.1.0.md) distributed as GitHub archives under Apache-2.0.
