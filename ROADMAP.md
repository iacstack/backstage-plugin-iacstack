# IaC Stack for Backstage roadmap

These milestones describe plugin scope without committing to release dates. v0.3.0 targets Controller 0.8 compatibility. Native composition for Controller 0.8.5 is in development under [ADR 0012](docs/adr/0012-public-output-composition.md). Features that depend on other products stay unavailable until the relevant contracts and runtime versions are verified.

## v0.5.0 · Planned — adoption, Controller 0.9 integration and extensible publishing

**Baseline:** the published plugin v0.4.0 (`2e4bdd2`) and hands-on Backstage/Kind adoption findings. All work below is scoped to **one v0.5.0 release**, not separate v0.4.1 or v0.6.0 milestones. Priorities P0/P1/P2 determine implementation order within that release, not deferral to another release. This is a roadmap for future design, implementation and qualification, not a statement of delivered features. Recheck cited source paths and reported findings against the actual development baseline.

**Product boundaries:** My Requests is the squad's home; following a request must not require Operations access. Never fail silently: communicate what happened, who owns the next action and whether a retry is safe without exposing sensitive inputs, credentials, raw stack traces or unauthorized metadata. Distinguish verified delivery receipts from live controller observations and display freshness honestly. Keep Backstage a generic, installable portal for experience and governance; the controller and execution engine remain responsible for infrastructure lifecycle. Do not hardcode a squad, cluster, SCM provider, workflow, module, or lab-specific configuration. Retain GitOps and direct Kubernetes submission modes and compatibility with existing reviewed definitions. Coordinate v0.5.0 with the [Controller v0.9.0 roadmap (PR #194)](https://github.com/iacstack/iac-stack-controller/pull/194); the Controller owns platform-intent interpretation, dependency impact and authoritative execution receipts. The plugin consumes these versioned contracts rather than implementing a second interpreter or execution engine. No v0.9.0 capability is advertised until its actual runtime and the plugin integration are qualified.

### P0 · Controller v0.9.1 operational status

**Scope update:** include this read-side change in Backstage v0.5.0 before release, not in a later patch. Follow the [released contract and examples](https://github.com/iacstack/iac-stack-controller/blob/v0.9.1/docs/operational-status-v0.9.1.md) and [Controller/CLI Kind evidence](https://github.com/iacstack/iac-stack-controller/actions/runs/53049748126/job/164268938294). That evidence does not qualify the plugin. Review the change against the actual source and keep older profiles independent. Do not infer new permissions from a read profile.

- [ ] Use the Controller's authorized `status.summary` in My Requests, Operations, stack details and Composition views. Present status, approval, drift, next action and age consistently with the CLI. Keep reason, technical phase, closure, actor and delivery in details. Distinguish the time since creation from the last observation.
- [ ] Show the accepted decision for the current attempt and plan. A delivered decision is not necessarily an approval; an approval is not technical authorization or proof of apply. Do not turn a stale, superseded or unverified record into an available review action. Keep permission checks independent of labels.
- [ ] Read `DriftDetected` consistently on stacks and compositions. Verify a child change, the aggregate, a higher-priority blocker and recovery. Never infer In sync from missing evidence.
- [ ] Keep the publishing receipt separate from Controller evidence. Test one request through the portal, including the interval before the Controller receipt arrives. Do not require provider-specific merge monitoring.
- [ ] Check mixed versions and absent summaries explicitly. Show unknown or stale evidence honestly. Verify focused UI/contract cases against the released Controller, document supported combinations and update English and Brazilian Portuguese labels. No broad requalification of unrelated functionality.
- [ ] Cover policy, closure versus effect, scheduled versus available retry, output freshness, dependency impact and who acts next. Keep the receipt when live evidence is missing. Focus release checks on changes to the read model and a small portal smoke test, reusing earlier valid evidence.

### P0 · Immediate feedback and status semantics

- [ ] Separate informational `[role="status"]` from `[role="alert"]` styling in `plugins/frontend/src/style.css`; use the existing `.ia-badge.good`, `.ia-badge.live`, `.ia-badge.warn` and `.ia-badge.bad` semantics in MyRequests.tsx and ProposalStatus.tsx. Success, in-progress, attention and failure must differ by text/icon as well as color, including supported themes, keyboard and screen-reader use.
- [ ] In GoldenPaths.tsx (Review) and OfferingCatalog.tsx, replace the ambiguous submit notification with a clear confirmation card (Git: request registered / task created; direct mode: intent submitted to cluster, only when acknowledged). Include a prominent link to `?area=myRequests&request=...`, the request identifier and next steps. Reuse an accessible integrated confirmation dialog instead of native `window.confirm` where useful; retain explicit review and preview binding.
- [ ] In ProposalStatus.tsx, MyRequests.tsx and the backend proposals/requests handlers, replace silent exception collapse and generic uncertain/partial/refused/received messages with bounded, safe categories and contextual instructions: SCM permission, Scaffolder failure, awaiting receipt, cluster authorization, temporary service failure or unknown. Show what the system knows, who should act and whether retry is safe. Distinguish rejected, pending and uncertain submissions; recover the existing receipt using correlation/idempotency before resubmitting. Do not retry a write merely because its response was lost.
- [ ] Correct the historical `Unreleased · 0.4.0` changelog heading and align public [Kind with Backstage Quickstart](https://iacstack.io/pt-br/docs/getting-started/backstage-kind/) (reported still referencing 0.3.0), installation, screenshots, English/Portuguese copy and examples with the released plugin and final v0.5.0 workflow. Keep Quickstarts short; do not imply a candidate is already published.

### P0 · My Requests: end-to-end timeline and live refresh

- [ ] Show a continuous, evidence-backed timeline for GitOps: request registered / Scaffolder task → proposal open → independent merge → GitOps sync → plan → approval or auto-governed path → execution → verified. For direct mode skip only inapplicable Git steps and show acknowledged intent creation. Support per-stack child timelines for composed Golden Paths, distinct partial/failed progress, and a parent summary that cannot hide an incomplete child.
- [ ] Cover the gap between Scaffolder task and journal/controller receipt explicitly (e.g. “Awaiting controller receipt”), then distinguish merge, sync, execution, and convergence. Track rejected, blocked, failed, unavailable, stale and other relevant outcomes without guessing. Link authorized task, PR/MR, Change Review, and evidence/log views using trusted destinations and verified identifiers, not arbitrary URLs. Requesters can see permitted progress without the Operations permission; review actions remain separate.
- [ ] Introduce bounded polling (target every 10–15 seconds while visible and non-final), independent refresh in ProposalStatus.tsx and MyRequests.tsx, and a batch “Refresh all” for a Golden Path's children. Avoid duplicate in-flight reads, pause while hidden where appropriate, apply backoff on failure and stop final-state polling unless explicitly refreshed. Do not mistake the current stale-clock update for a data refresh. Show last successful observation, the five-minute stale threshold, current refresh state and manual recovery.
- [ ] Clarify drift and action labels with short tooltips for N/A, Unknown, Stale, Not reported and Detected. Never treat missing data as healthy, a successful push as a deployment, or an executor's success alone as verified convergence.

### P0 · Scope and group authorization

- [ ] Extend `plugins/backend/src/access.ts` and `router.ts` grants to resolve authenticated Backstage Catalog groups alongside existing user entity grants. Enforce requester ownership and explicit squad membership on the backend before querying, counting, paging, caching and returning journal records, children, stacks, namespaces, operations, evidence and review data. Allow operators/reviewers only their explicitly authorized scopes; do not require Operations access to read one's own request. Use `scope.groups` for real server-side scope enforcement rather than only a `mine` hint. Retain existing grants through a documented migration, including installations with multiple groups, namespaces and clusters; missing/unresolved/revoked memberships must fail closed without leaking names or counts. Test overlapping memberships, revocations, deep links, cross-squad accesses and cache isolation.  
- [ ] Preserve separate consume/design/decide permissions, approved destination allowlists, independent review, request attribution, cluster RBAC and readback integrity in both submission modes. Never infer reviewer authority from squad membership or UI visibility.

### P0 · Controller v0.9.0 contract integration

Integrate the three maintainer-prioritized [Controller v0.9.0 capabilities](https://github.com/iacstack/iac-stack-controller/blob/docs/roadmap-v0.9.0-platform-intent/docs/roadmap-v0.9.0-platform-intent.md) in the same Backstage v0.5.0 milestone. The final wire fields, endpoints and support matrix follow the accepted Controller design and qualified release, not illustrative roadmap YAML.

- [ ] **IaC Stack Composition:** read the authorized, versioned Controller catalog and its typed public parameter schema. Retain the platform engineer's Capability/Golden Path authoring experience by producing the Controller's reviewed, versioned catalog definitions (or an explicit migration from existing definitions) instead of maintaining two competing interpretation engines. Squads see only authorized consumable capabilities/Golden Paths, submit high-level parameters, and the plugin generates one `IaCStackComposition` intent referencing the approved template/version in the correct namespace. Use the same intent contract for GitOps and direct Kubernetes modes. Controller resolves and reconciles the ordinary child IaCStacks; the portal must not independently render/create technical children in this mode or interpret missing outputs as complete. Preserve preview binding, trusted source/version and request authorization. Existing installations on supported pre-0.9 runtimes and directly declared IaCStacks keep their current workflow; document version-aware migration without rewriting live resources or requiring portal-specific CRDs. If the new contract is unavailable, make the limitation explicit and never silently fall back after submission.
- [ ] **Output Contracts V2:** consume the Controller's authorized, granular output-change/consumer-impact evidence and show relevant affected or unknown downstream stacks in Studio, My Requests, Operations and review views as appropriate. Explain the reason and actual observed revision using the Controller's correlation, not a competing impact algorithm. Distinguish verified affected, unchanged, unknown and stale. Do not expose sensitive values or convert a read-only impact check into a write; no review bypass. Keep v0.8.5/0.8.7 native input/output and dependency behavior intact.
- [ ] **Bounded Execution History:** query the Controller's actual versioned attempt receipts and Composition/child correlations for authorized My Requests and Operations history and evidence. Present immutable attempt identity, revision, trigger, time, outcome, approval/policy and permitted artifact reference; distinguish current live status from retained attempt receipts and explicitly show unavailable, expired and forbidden evidence. Keep the Backstage Request Journal for portal submission, task, PR/MR and synchronization events that occur before or outside Controller admission, not as a second infrastructure execution-history database. Reconcile using trusted correlation, preserve existing journal records and retention, and do not infer successful execution from a delivery receipt. Do not copy raw plans/state/logs/secrets into journal or UI.

**Acceptance:** verify actual v0.9.0 installed artifacts and contracts when available, not mocks alone. Exercise a platform-authored catalog and squad submission of a multi-stack Composition via a GitOps review plus a direct-Kubernetes scenario; compare the resulting Controller child identities, progress, approval and outputs to the portal, starting from one high-level request. Demonstrate verified selective downstream impact and unrelated/unknown cases, multiple correlated attempts with retention and authorization, and no false success or cross-squad data exposure. Validate legacy direct IaCStack and supported 0.8.5/0.8.7 configurations separately. No feature claim or automatic release dependency is inferred from the roadmap alone; coordinate implementation and compatibility qualification with the Controller team.

### P1 · Golden Path composition and discoverability

- [ ] In OfferingCatalog.tsx and GoldenPaths.tsx, explain why a candidate output is not eligible at the field where it is selected. Cover producer/consumer ordering and dependsOn, `wireProfile: native-json-v1`, producer `reconciliation.mode: Continuous`, enum/pattern/context/allowedOverrides/publicKey restrictions, exact type and outputOnly semantics. Reuse the authoritative validation logic; do not weaken constraints to make an option appear.
- [ ] Make `missingOutputs` and other blockers identify the exact affected fields and show how to resolve each before Save/Continue; users must not need to inspect hidden validation rules. Render producer.output → consumer.input on the stack card/graph, clearly distinguish fixed/shared/exposed/dynamic inputs, and preserve schema validation and preview determinism.
- [ ] Decide and document the legacy Builder compatibility/migration strategy; provide an explicit transition to the native output-to-input builder, without silently changing published definitions or existing stacks.

### P1 · Extensible publishing through Backstage Scaffolder

Platform teams should be able to reuse their existing Backstage SCM integration and review workflow without adding provider-specific code to IaC Stack. This is a required v0.5.0 architectural change (not merely an additional Git provider). The [current SCM guide](docs/scm.md) and [ADR 0002](docs/adr/0002-gitops-proposals.md) remain in effect until a reviewed successor is accepted.

**Separation of responsibilities:** IaC Stack handles catalog/intent generation, validation, preview, authorized destination and correlation. Backstage's own Scaffolder backend and the host's configured SCM integrations or registered organization-specific actions handle repository authentication, branch/commit and PR/MR creation. The organization's existing review and GitOps workflow handles review, merge and synchronization. Controller handles the applied intent and execution lifecycle. The plugin must not require a built-in GitHub/GitLab/Gitea client or require an organization to install an IaC Stack-specific local provider plugin merely to use its already-configured Git integration. A custom Gitea publisher used in a lab is an optional host-side reference, not a dependency of the plugin.

- **Configure once per destination.** Let the administrator bind an approved destination to a trusted publisher registered in the Scaffolder backend; document the configuration contract independently of provider names. Keep the existing template entry points (`iacstack:golden` and `iacstack:propose`). A publisher can wrap a Backstage provider action or an organization's own action. Requesters cannot select arbitrary actions, credentials, repositories, branches or paths.
- **Keep the preview binding.** IaC Stack reauthorizes the requester, regenerates the manifests and checks the exact bytes, paths and base revision against the confirmed preview. The publisher uses the host's credentials to create the branch, commit and PR or MR. It must support independent read-back of the actual change.
- **Track the real review.** Define a versioned receipt linking the request and task to the repository, base and head revisions, review ID and URL. Verify the remote diff before confirming publication in My Requests. Track merge, GitOps sync and execution separately. Preserve independent review and never auto-merge.
- **Acceptance checks.** Demonstrate the same template with an existing Backstage provider integration and a separately registered custom publisher (for example, a host-side local Gitea integration). Qualify both a legacy direct IaCStack manifest and a v0.9.0 Composition manifest where supported. Prove that the provider-specific transport can be replaced outside the plugin. Check that switching publishers requires no plugin rebuild. Reject stale previews, extra files, untrusted bindings and unverifiable receipts. Recover from a lost response without duplicating a PR. Preserve existing configurations and keep unqualified providers disabled.

Design should document the adapter/receipt boundary, host registration, destination mapping, migration of existing provider-specific code and configuration, independent trusted readback and failure behavior. Preserve current integrations through a documented compatibility adapter or migration path; no host-specific provider code added to core. Propose a successor ADR if the trusted action boundary changes.

### P1 · Provider-neutral readback and direct Kubernetes intent

- [ ] Qualify equivalent GitLab MR and GitHub PR status/readback and demonstrate a separate registered/custom publisher (e.g. Gitea). Reuse the generic publisher/receipt adapter above rather than embedding a second GitLab- or Gitea-specific execution path in the plugin. Do not advertise unqualified providers. Cover rejected or unavailable remote evidence, protected reviews, correlation after merge and duplicate submissions.
- [ ] Decide, document and qualify the safe direct Kubernetes API mode beyond current create-only POST behavior: update, retry and cancellation only where existing controller contracts, authorization, attempt identity, resource versions and readback permit them. Otherwise clearly label the capability as experimental/limited, explain unavailable actions, and preserve compatibility. No direct workflow execution, arbitrary cluster mutation, automatic apply or bypass of approval.

### P1 · Change Review productivity

- [ ] Add authorized filters by squad, environment and risk where trusted data exists, and evaluate safe batch actions for multiple child stacks of one Golden Path. Preserve explicit human review, plan identity/expiry, individual authorization and audit trail; no auto-approval or implicit approval of unreviewed children. Show individual outcomes and partial failures; never report batch success when some actions fail.

### P2 · Operational maturity and release qualification

- [ ] Exercise release candidates using the existing maintainers lifecycle, supported host Backstage setup and actual installed package artifacts, not only fixtures or the Playground overlay. Qualify the published Controller 0.8.7 and separately the actual v0.9.0 runtime for Composition, Output Contracts V2 and bounded execution history once qualified, and preserve/test 0.8.5 compatibility, CRD version/alias and native typed input/output behavior; do not mark experimental runtimes qualified until evidence exists. Cover GitOps with real independent PR/MR review and sync; direct Kubernetes; real manual approval and rejection, monitoring and My Requests; Golden Path dependencies; Terraform/OpenTofu and Ansible; drift, retries, uncertain receipts, scope/authorization and multiple squads/clusters. Run repeatable full Kind coverage and a separately authorized real AWS scenario for AWS-specific claims; record what passed, failed or was not run rather than implying success. Use free hosted CI for ordinary checks and keep any cloud cost within separate authorization.
- [ ] Document the Request Journal purge task in the host Backstage configuration: scheduling, ownership, retention and safe cleanup; verify expiration does not turn old requests into misleading live status or remove active records. Keep host database and identity implementation generic rather than imposing a new service.
- [ ] Review and resolve or safely document dependency findings, including the reported `GHSA-x8j4-g9rr-8j87` React Router 6.x / Backstage 1.58.0 exception and moderate transitive Refractor/PrismJS and Material Table Core/UUID alerts. Verify current advisories, compatible upstream versions and actual runtime reachability before selecting an update; do not introduce incompatible host dependencies or claim absence of issues without evidence.

### v0.5.0 acceptance targets

- [ ] From an authorized squad's submission, registration and a clear My Requests link appear within five seconds of the submit action in the qualified test environment; if registration is not yet acknowledged, show explicit pending/uncertain state instead of false success.
- [ ] No silent failure or disabled submission control without an accessible, actionable explanation. In a blocked request, a squad member can identify the responsible next actor and next step within 30 seconds from My Requests without entering Operations.
- [ ] Verify the timeline accurately with real receipts, Git review, sync, controller status, approval and execution for a multi-stack Golden Path; include direct-mode and uncertain/partial cases. Demonstrate that unauthorized squads cannot access another squad's request or evidence and cannot approve its plan.
- [ ] Confirm identical user experience for equivalent registered publishers without plugin rebuild; preserve provider-neutral core and independent review. Verify a v0.9.0 Composition submission/child lifecycle, selective output impact and retained execution receipts against the Controller's actual evidence, including compatibility and graceful explicit unavailability on prior supported versions. Test English/Portuguese, light/dark and supported accent themes, keyboard and mobile layout.
- [ ] Update the roadmap, operator/author/squad docs, examples, changelog and release notes; list compatibility results, remaining limitations and any upstream security exceptions explicitly. Deliver as one v0.5.0 release after the established qualification/build process; this roadmap is not an implementation or publication approval.

## v0.2.6 · Development

This version incorporates the entire unpublished v0.2.5 checkpoint below. [Central Git catalogs](docs/central-catalog.md) separate authoring and consumption from operational access. Explicit schema and context bindings govern all versioned inputs. [Development evidence](docs/development-0.2.6.md) and integrated qualification remain separate. Wait for official controller v0.7 artifacts before testing that runtime. No independent v0.2.5 release is planned.

## v0.2.5 · Incorporated development checkpoint

Split [four areas](docs/areas.md) by effective grants, add a central managed change queue, simplify registration of a new offering using approved source bindings and preserve the v0.2.0 catalog. See the [local checks](docs/development-0.2.5.md). Controller v0.6.0 remains required. Release qualification is pending.

## v0.1.0 · Delivered

The [first integration release](docs/release-0.1.0.md) shipped installable GitHub archives, Fleet and Catalog views, topology, retained execution history, authorized evidence and operations, individual requests and the [Golden Path Builder](docs/golden-paths.md) with four built-in stack types. It includes GitOps proposals through trusted Scaffolder actions and the managed review flow. The release notes record the provider and human-validation limits.

## v0.2.0 · Implementation and evidence

[Qualification](docs/release-0.2.0.md) distinguishes implemented behavior, the two-context qualification of the published controller and outstanding review checks. [Installation](docs/install.md) requires controller v0.6.0. Runtime checks require the exact digest of the official image.

The sections below retain the original acceptance criteria. The [catalog guide](docs/catalog.md) covers the new versioned paths and the explicit legacy mapping. Verified links depend on host-provided receipts and permissions. Retention, policy details and structured evidence depend on trusted producers. The plugin cannot reconstruct missing data.

## v0.2.0 · Versioned stack offerings (first priority)

**Development requirements for plugin v0.2.0.** Support search and selection across 300+ authorized offerings, immutable versioning at three levels, a restricted JSON Schema and shared Golden Path parameters.

**Goal.** Let platform teams publish a reusable stack offering once and use it in both individual requests and composed Golden Paths. It requires no change to the controller or the IaCStack CRD.

**Why this comes first.** In [v0.1.0](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/plugins/backend/src/blueprint.ts), Golden Paths support four built-in types (`network`, `ec2`, `database`, `ansible`) with one schema of up to eight fields per type. The type determines the module directory and workflow alias. Two Ansible nodes therefore share a field set even when one installs agents and the other configures Nginx. [Individual templates](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/plugins/backend/src/access.ts) also use a fixed list. Adding more built-in types would keep every new platform service tied to a plugin release.

### Platform registration and trust

Store declarative definitions in reviewed Git. The platform explicitly allowlists each offering ID and version per authorized destination, including the permitted source and workflow binding.

1. **Golden Path.** Pin the reviewed blueprint version to its Git commit. Each node references an explicit offering ID, version and content digest. Publishing a newer offering leaves existing blueprints unchanged.
2. **Offering.** Freeze the reviewed display name, description, parameter schema, source repository and relative path, source SHA and workflow binding for each ID and version. Cover these fields in the offering digest. Register the definition's repository, path and reviewed commit separately from the source SHA.
3. **Module or playbook.** Pin the Terraform or OpenTofu module or Ansible playbook to a full immutable Git commit SHA. Display a friendly tag or semantic version alongside the SHA. Never resolve execution from a mutable tag, branch or `latest`.

Allow explicit selection among approved versions. Upgrade through a new reviewed Git revision and a new version of each changed offering or Golden Path. Reject duplicate IDs at the same version, moved pins and missing or revoked bindings.

Resolve all references on the backend. A caller can select an authorized offering and destination. Reject caller-supplied repositories, paths, revisions, workflow names, actions and scripts. Do not scan repositories, inspect executable code to infer inputs or run a module to generate a form. Keep definitions outside Argo CD's manifest path.

### Golden Path builder · Finding and selecting offerings

Replace the fixed stack-type buttons with a searchable offering picker that scales to 300+ reusable offerings. The picker lists approved definitions for creating stacks. Fleet remains the inventory of provisioned IaCStack instances. Adding or removing an offering edits the draft graph only.

- **Scope before search.** Apply the caller's RBAC and destination allowlist on the backend before searching, sorting, counting or paging. Restrict suggestions, filter values, totals, summaries and schema lookups to the same authorized set. Isolate cached results by identity and scope. Clear stale results and revalidate selections when the destination or permissions change.
- **Discovery.** Search by name, ID or description. Combine filters for category, technology, domain and version, with tags and owner when available. Offer stable sorting and bounded server-side pagination. Return only lightweight, authorized metadata such as ID, name, short description, version, tags and lifecycle status. Fetch the selected version's schema on demand after rechecking access. Virtualize visible rows when useful. Never download the entire catalog to populate the picker.
- **Composition.** Inspect the summary, parameter schema and pinned version before adding an offering. Keep multiple selections across searches and pages. Let authors add or remove nodes, inspect their pins and configure fixed, exposed or shared parameters and `dependsOn` in the graph. Flag broken dependencies after removal and block invalid previews.

### Parameter schemas and shared values

Use a standard JSON Schema subset for both offerings and shared inputs. Require a flat root with `type: object`, named `properties`, an explicit `required` list and `additionalProperties: false`. Allow scalar `string`, `integer` and `boolean` fields with type-compatible `enum`, `default`, `pattern`, `minimum` and `maximum`. Use `title` and `description` as plain text. Reject unsupported keywords, duplicate keys, undeclared required fields, invalid defaults and unknown inputs. Bound schema and payload bytes, field and choice counts, string lengths and integer ranges. Restrict patterns to a safe, bounded subset with predictable matching cost. Disallow external references, scripts, dynamic code generation and `eval`.

Evaluate the [Backstage Scaffolder form conventions and RJSF](https://backstage.io/docs/features/software-templates/writing-templates/) for accessible rendering. Compare the [existing action boundary](plugins/backend/src/scaffolder.ts) and [Scaffolder action validation](https://backstage.io/docs/features/software-templates/writing-custom-actions/) with a strict backend validator for this subset. Require identical validation outcomes across entry points. Keep the trusted template and action fixed. Treat every offering as data and enforce the contract on the backend even when callers skip the UI.

Define common values once per Golden Path. Validate the requested service name once and resolve its authorized context on the server. Derive owner, environment, identity and destination from authenticated scope and policy. Prevent overrides through defaults, user inputs or bindings. Keep these reserved values separate from author-defined fields. For each eligible field, choose one source only.

| Source | Author configuration | Squad experience |
| --- | --- | --- |
| Fixed | An allowed constant or validated default | Read-only |
| Exposed | A field belonging to one stack | Enter the value in that stack's group |
| Shared | An explicit reference to one declared common parameter | Enter a user-editable value once, or see the server-provided context |

For example, when two offerings declare compatible integer fields, bind a single `retention_days` parameter to `agents.log_retention_days` and `web.access_log_days`. Require the shared type, allowed range and default to satisfy both schemas. Revalidate the resolved value against each target. Reject missing or duplicate declarations, unknown references, multiple sources for a field, incompatible constraints and missing required values. Allow direct named bindings only. Include the binding map and resolved values in the preview digest so rewiring a field invalidates the preview even if its rendered value stays the same.

Keep `secretRef` as an opaque, platform-approved reference carried in a string field with a separate binding policy. Authorize the reference for every consuming target. The plugin never retrieves the secret. Reject plaintext secrets and keep them out of forms, Git, logs and action output.

All v0.2.0 shared parameters are known before rendering. Use `dependsOn` for execution order. Values produced during execution belong to a future design.

### Example · Linux Web Server

These illustrative registrations share a platform-approved module repository. Each row has its own reviewed definition and module SHA. See [the portable definitions](examples/catalog) for the implemented shape.

| Offering and purpose | Module path and bound alias | Offering parameters | Blueprint choices |
| --- | --- | --- | --- |
| `ec2-linux@v1` · Linux instance for the service | `modules/ec2-linux` · `web-tofu` | `instance_type` required enum of `small` or `medium`, `disk_size` integer 20–200 GiB with default 40 | Expose instance type and fix disk size at 40 |
| `security-agents@v1` · Install host agents | `modules/security-agents` · `web-ansible` | `agent_type` required enum of `audit` or `metrics`, `version` required enum of approved agent versions | Fix both fields to reviewed values |
| `nginx@v1` · Configure the web endpoint | `modules/nginx` · `web-ansible` | `port` integer 1024–65535 with default 8080, `server_name` required string constrained to an approved DNS suffix | Fix port at 8080 and expose server name |

The builder names the nodes `compute`, `agents` and `web`. It sets `agents.dependsOn` to `[compute]` and `web.dependsOn` to `[agents]`. The two Ansible offerings use the same workflow alias with independent schemas. For `payment-web`, the squad chooses only `compute.instance_type` and `web.server_name`, grouped by stack. The renderer resolves the dependency names to the generated stack names.

### One contract for both request paths

- **Individual request.** Generate the form from the approved schema, show the permitted fields and defaults, then preview one IaCStack and propose its GitOps file through the trusted Scaffolder action.
- **Golden Path.** Authors select versioned offerings and configure bindings and dependencies. Exposure may narrow the offering's choices. Validate unique stack identities and a complete acyclic graph. Publish the portable blueprint by reviewed PR and pin its commit. Show editable shared parameters once and group the remaining exposed fields by node.
- **Validation and rendering.** Validate on the server at registration, preview and submission, including direct Scaffolder calls. Bound graph size. Apply validated defaults only to absent values and preserve explicit zero and false. Reject implicit input coercion. After validation, serialize into `spec.inputs` as `map[string]string`. Preserve strings, use decimal integer strings such as `"40"` and lowercase boolean strings `"true"` or `"false"`. Omit absent optional inputs with no default.
- **Review and authorization.** Preserve per-user Backstage permissions, Kubernetes identity and RBAC, separate authors, requesters and independent reviewers. Recheck the target, repository, base branch, paths and all pins at submission. Bind the preview digest to the resolved versions, bindings, destination and exact file bytes. Require a new preview after any change. Retain deterministic branches, conflict detection and idempotency. Only trusted Scaffolder actions may open a PR or MR for independent review. No direct base writes, automatic merges, cluster writes or workflow execution from this flow.

### Compatibility and acceptance

Keep v0.1.0 blueprints and individual templates readable through an explicit compatibility mapping per destination. Preserve each legacy type's field choices, module path, revision, alias and rendering. Offer migration through a reviewed new blueprint version with a manifest diff. Never silently repoint old pins or fall back to a different offering when a binding is unavailable.

1. Register two unrelated offerings via reviewed Git and platform configuration alone. Both become available to authorized users without a plugin code change.
2. Run the example above through the builder and squad UI. Verify distinct Ansible forms, exactly two exposed inputs, correct dependencies and three manifests with string values in `spec.inputs`. Reject cycles, duplicate names and missing dependencies.
3. Request the same offering individually and within a Golden Path. For equivalent inputs and scope, compare the resolved source, alias, validated inputs and previewed bytes against each proposed Git file.
4. Exercise the API and Scaffolder directly. Reject unauthorized parameters, modified fixed fields, raw secrets, invalid constraints, injected targets or workflows, revoked versions and stale digests before any SCM write. Verify a repeated submission cannot create a second proposal.
5. Replay legacy examples and compare manifests byte for byte. Verify independent review, scope isolation and an explicit failure for an unavailable mapping.
6. Test with 300+ authorized offerings plus restricted entries in another scope. Search, combine filters, sort and select several offerings across pages. Verify version pins, schema details, graph edits and removal. Confirm that restricted metadata never appears in results, counts, suggestions, direct lookups or cached responses.
7. Complete the same selection flow by keyboard and with a screen reader. Verify focus retention and announcements for results and selections. Measure search latency and inspect network payloads and rendered row counts as the catalog grows. Opening and paging must keep transfers and rendered rows bounded by the page or viewport size.
8. Publish a second offering version with a new source SHA. Verify the original Golden Path still renders identical files and only an explicitly upgraded, reviewed version uses the new pin. At preview and submission, verify the backend checks schema, source and workflow compatibility and recomputes each offering digest. Reject incompatible bindings, digest mismatches and stale previews before any SCM write.
9. Exercise the schema subset in the UI, API and direct action. Verify defaults, zero, false and deterministic string output. Reject unsupported keywords, unsafe patterns, oversized values, type mismatches and unapproved secret references without retrieving secrets.
10. Bind one shared value to two compatible fields and verify one prompt and two correct manifest inputs. Reject missing, conflicting or incompatible bindings, forged scope values and arbitrary expressions. Change a binding without changing its value and confirm that the old preview cannot be submitted.

## v0.2.0 · Edit a published offering or Golden Path

Let authorized platform authors open a published definition in the builder. Load its YAML from the registered Git path at the reviewed commit, verify its digest and start a draft with a new version. Show the source version and a diff. Validate migration from the original schema, including required fields, defaults, parameter bindings, pinned offerings and dependency order. Flag breaking changes before review. Keep existing versions, consumers and provisioned stacks unchanged.

**Acceptance.** Round-trip one offering and one composed blueprint. Verify each edit creates a new versioned file through a separate Scaffolder PR or MR with independent review. Publication still requires an explicit approved pin. Reject an existing version, stale source, incompatible mapping, missing dependency or cycle. Test concurrent edits and repeated submissions. Reuse an exact proposal receipt when verified, surface conflicts and never overwrite published YAML or submit blindly after an uncertain outcome.

## v0.2.0 · Preview as squad

Give authors a read-only simulation of the squad form within their own authorized design scope. Use the same backend validation and renderer as consumption with sample inputs. Show shared values once, editable fields by stack and the effect of fixed values, defaults and type constraints. Label the preview as a simulation. It cannot establish another user's eligibility.

**Acceptance.** Compare the simulated form and rendered files with an authorized request using the same definition, scope and non-sensitive inputs. Reject invalid types, out-of-range values and fixed-field overrides. Verify no impersonation, lookup of another user's grants, secret retrieval, reusable submission receipt, Scaffolder task, PR, apply or cluster mutation is possible from the simulation, including direct API calls.

## v0.2.0 · Version and deprecation badges

In consumption and stack Overview, show the verified version alongside independent **New version available** and **Deprecated** indicators. Use only approved catalog lifecycle metadata and versions visible in the current scope. Verify the selected pin during consumption and the deployed manifest's provenance in Overview. Never infer a version from a stack name or a newer Git head. Distinguish a confirmed absence of newer versions from unknown metadata or unavailable provenance.

**Acceptance.** Test a current version, a newer approved version, deprecation with and without a replacement, a revoked pin and unverifiable provenance. Keep older versions selectable while policy permits. Explain any restriction, require explicit version selection and review, and never upgrade automatically. Verify search responses exclude full schemas and opening one result fetches only its authorized schema.

## v0.2.0 · Downstream dependents in Governance and Topology

Show a concise list of direct and transitive dependents by following declared `spec.dependsOn` edges in reverse within the authorized cluster and namespace. Distinguish declared relationships from blocking confirmed by current controller status. Attribute a block to the selected stack only if the evidence identifies it. A blocked dependent may have another unmet prerequisite. This view describes observed dependencies and makes no Terraform impact prediction. Reuse existing data without a new controller.

**Acceptance.** Test a chain, a diamond with shared dependents, a cycle, a missing reference, a healthy dependent and a block caused by another prerequisite. Deduplicate nodes, terminate traversal on cycles and distinguish an empty result from an incomplete view. Treat stale status, partial pages, unavailable scopes and denied access explicitly without revealing hidden names or counts.

## v0.2.0 · Topology node labels

**Observation.** In [v0.1.0 Topology](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/plugins/frontend/src/Portal.tsx), a node can display `DriftDetected · Drift Detected`. Repeating the same observation makes a crowded dependency map harder to scan.

**Proposed display change.** Show `Drift Detected` once when the reason and drift status convey the same fact. Keep a distinct reason alongside the drift status when it adds information. Until then, the full reason remains visible on the node. Keep this change local to the Topology presentation and preserve raw values, unknown states, API contracts and other views.

**Acceptance checks for implementation.** Add a unit test for the equivalent pair, a distinct reason and unknown drift. Verify a rendered map with those cases at desktop and narrow widths. Check that the equivalent text occurs once and that no distinct diagnostic is hidden.

## v0.2.0 · Portal heading

The v0.1.0 landing page gives `Fleet Overview` the most prominent position. This makes it harder to identify the plugin when opening the page from a deep link or seeing a cropped view.

Pair the official logo with `IaC Stack` as the primary heading. Use a smaller `Infrastructure Operations` subtitle, shortened to `Operations` if space is limited. Reserve `Fleet Overview` for a secondary view or tab name if needed. Keep the change inside the plugin content area and retain Backstage navigation, theme and global branding.

Check both light and dark themes at desktop and mobile widths, including zoom, contrast, heading hierarchy and accessible logo treatment. Ensure screen readers announce the product name once and the header leaves the fleet controls easy to reach.

## v0.2.0 · Fleet connection status

[Portal.tsx](plugins/frontend/src/Portal.tsx) renders one status chip per cluster and namespace while showing only the cluster name. Two accessible namespaces can look like two connections. A failure in just one namespace is difficult to locate.

Group chips by cluster and expose the namespace list with each scope's status and any partial results. Show a mixed or incomplete state whenever some scopes fail or return partial data. Keep `Forbidden` and `Unavailable` distinguishable and preserve successful rows. Until then, use the per-scope details to investigate access and connection failures.

Test two healthy namespaces, mixed success and denial, partial responses, an unavailable cluster, multiple clusters and recovery after refresh. Verify that one healthy namespace cannot make the entire cluster appear healthy. Keep existing authorization boundaries, API data and namespace filters.

## v0.2.0 · My Squad

Open Fleet with **My Squad** selected when authenticated Backstage group memberships map to known teams. Include the union of matching teams within the user's authorized scopes, deduplicate instances and let users narrow the selection or explicitly switch to **All authorized stacks**. If membership is missing or unmapped, explain that My Squad is unavailable and offer the authorized fleet without guessing a team. Optional per-user preferences must be revalidated when membership or access changes.

My Squad is a display filter. The backend enforces scope and RBAC before filtering, counting or paging. A client-supplied team, saved preference or group name cannot grant access. Keep missing or partial scopes visible and distinguish incomplete results from an empty squad.

**Acceptance.** Test single, overlapping, unresolved and revoked memberships, explicit switching, partial failures and preference isolation across sign-ins. With 300+ provisioned instances, measure filtering and paging latency, check stable pages and totals, and reset pagination on filter changes. The [Catalog entity Infrastructure tab](plugins/frontend/src/index.tsx) shipped in v0.1.0. Verify its documentation and that switching filters preserves the entity boundary in the existing tab. In the next demo, open a Catalog entity and point out its existing Infrastructure tab.

## v0.2.0 · GitOps traceability in stack details and Requests

Show authorized links to the originating PR or MR, exact Git commit, Scaffolder task, GitOps application when available and native executor workflow. Treat **proposal submitted**, **commit reviewed** and **sync observed** as separate facts. A proposal receipt alone proves neither review nor synchronization. Support installations without Argo CD and omit unavailable links independently.

Reuse [Scaffolder outputs](plugins/backend/src/scaffolder.ts), [GitOps proposal metadata](plugins/backend/src/gitops.ts), trusted SCM and Catalog integrations and verified render provenance. Correlate each manifest with its repository, path, revision and destination. Match the live stack identity and execution UID where applicable. Check caller access to each linked resource on the backend. Construct links from trusted hosts and validated identifiers. Never follow or display arbitrary annotation URLs or expose credentials. No parallel database, controller change or direct stack patch is needed for these links.

**Acceptance.** Verify real GitHub PR and GitLab MR flows in authorized sandboxes, including a multi-stack proposal. Check the exact task, reviewed commit, observed revision and workflow links independently. Test missing integrations, deleted records, HTTP 403, malicious hosts, cross-scope metadata and ambiguous matches. For manual edits, merges, rebases or squashes that break correlation, leave the origin unverified and omit the PR or MR link. Preserve other verified evidence without revealing restricted metadata.

## v0.2.0 · Execution steps and evidence

[Operations.tsx](plugins/frontend/src/Operations.tsx) lists the nodes returned by [evidence.ts](plugins/backend/src/evidence.ts), including structural Argo `Steps` and `StepGroup` nodes. These rows make it harder to find actionable steps or associate logs with their source.

Show executable steps and approval checkpoints by default. Keep the complete node tree available in an accessible expandable view, including structural failures and unknown node types. Surface failures even when details are collapsed. Place authorized logs and artifacts directly under the selected step. Retain all existing redaction, truncation, authorization and attempt checks.

Test nested groups, suspended approvals, repeated names across attempts, denied evidence, keyboard navigation and narrow layouts. Switching steps or attempts must clear stale evidence and ignore late responses. Preserve the [controller's zero-based attempt numbers](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/internal/controller/attempts.go), including the initial attempt `0`. Verify History and Execution distinguish zero, a retry and an absent attempt from the execution sequence.

**History locale.** The [v0.1.0 formatter](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/plugins/frontend/src/model.ts) uses English dates and the viewer's time zone. For v0.2.0, use the active Backstage UI locale consistently in History, Execution and Fleet. Verify the same instant across views in English and Brazilian Portuguese, including a device locale different from the UI. Preserve missing timestamps as an em dash. Set English explicitly for English demo captures only.

**Plan summary.** Show add (+), change (~), replace (+/−) and destroy (−) counts with text labels only from an authorized, sanitized, structured plan tied to the selected attempt. Keep the original sanitized text available. Never infer an official plan from arbitrary logs or turn unavailable counts into zero. Test replacements without double counting, a verified empty plan, text-only evidence, denied access and stale or mismatched attempts.

## v0.2.0 · Governance review card

**Change ticket.** When the reviewed gate declares `chg`, display **Change ticket (CHG)** with a programmatically associated label. Give the ticket and **Confirm the reviewed plan ID** distinct space and stack the fields on narrow screens. Keep the payload key `chg` and the existing [decision rules](plugins/backend/src/commands.ts). Preserve exact plan ID confirmation, required fields for approval, rejection behavior, expiry, receipt checks and authorization.

**Human review and policy.** Give approval status, deadline and reason a separate section from policy evaluation. Attribute the request to a manual gate or a policy recommendation only when the contract identifies the source for the current execution. A pending approval alone does not identify its origin. Show a verified policy decision and its reason independently. Use `Not configured` or `Not evaluated` only when explicitly supported by the contract. Preserve `Unknown` for missing, unrecognized or mismatched evidence, as in the [v0.1.0 projection](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.1.0/plugins/backend/src/contract.ts). Never infer configuration, evaluation or permission to proceed from `Unknown`.

For a confirmed pending gate with unknown policy, explain on the card that human approval is pending and no policy result can be verified for this execution. Keep the same action eligibility and denial rules.

**Policy findings.** Display only the rules and severity explicitly reported by an authorized structured policy result bound to the same stack and execution attempt. Preserve a verified decision when finding details are unavailable. Never invent findings, derive severity from free text or infer approval origin from a rule. Test verified findings, missing severity, mismatched attempts, redaction and denied access.

**Acceptance.** Add unit tests for the accessible label, unchanged approval and rejection payloads, plan confirmation and permission checks. Cover a manual gate without policy evidence, a verified policy recommendation, a denial, an unknown origin and a policy result from a different workflow UID. Test explicit configuration and evaluation states only where supported. Add visual tests at desktop and mobile widths in both themes for field spacing, keyboard focus, long plan IDs and the two independent status sections.

## v0.2.0 · Qualify delegated manual retry

**Scope.** Qualify the existing immutable request and readback against a compatible controller, CRD and CLI release. Require the qualified controller v0.6.0 runtime. The [development contract](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/docs/design/rfc-005-007-development.md) provides the starting point for verification.

**Motivation and value.** Operators need to recover a known technical failure without replaying unverified effects, skipping a change window or replacing the original inputs.

**Alternative today.** Inspect retained evidence and escalate to the platform owner. The portal does not set the administrative annotation or reinterpret a run as a retry.

**Proposal, impact and compatibility.** Revalidate the existing resource, CLI, original attempt binding, Go snapshot encoding and closure diagnostics against the published controller. Require the verified registry digest. At this SHA the CLI status execution view exposes sequence, workflow UID and eligibility, while attempt and terminal reason come from Kubernetes. Recheck the final CLI shape before claiming full parity. No second retry API is needed.

**Risk.** Duplicate effects after uncertain closure, stale approvals or policy bypass. Require the RFC's R01–R09 suite before exposing it.

## v0.2.0 · Retained attempt identity

**Dependency.** Verify the finalized RFC-008 contract before consuming additional attempt metadata. Preserve the existing history view when fields are absent. No persistent history service is planned here.

**Problem and evidence.** [Execution status](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/docs/iacstack-execution-contract.md) describes the current attempt. On switching from the Day-2 request to the slot, the previous Workflow remained present but its controller-specific result, trigger, policy details and sequence were not universally available from Argo. A deleted automatic Workflow can leave no retained attempt.

**Motivation and value.** An auditor should be able to tell executor success from verified convergence and identify retries after retention changes.

**Alternative today.** Correlate retained Workflow UID, individual request and current status, label missing fields unknown and use existing audited archives separately.

**Proposal, impact and compatibility.** Evaluate a bounded, versioned execution receipt or export in the controller and CLI with immutable attempt, stack, Workflow and request identifiers, trigger, resolved revision, times, policy identity and technical outcome. Keep the wire format additive and optional. Reuse an existing archive before introducing storage.

**Risk.** Unbounded API objects, disclosed inputs and incorrect attribution. Exclude payloads, actors from untrusted metadata and state. Test recreation, TTL and partial data.

## v0.2.0 · Machine-readable runtime capabilities and review integrity

**Dependency.** Recheck the controller's capability and uncertainty projections at the agreed SHA. The test profile only trusts the explicit image attestation plus live deployment, discovery and execution fields.

**Problem and evidence.** The [run contract](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/docs/run-request-api.md) requires a compatible authorization-enabled runner. The [managed gate](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/internal/execution/approval.go) identifies an artifact and plan ID. Controller v0.6.0 exposes review metadata and runtime capabilities. The plugin checks the review file's exact digest, size and media type against the current gate. CRD discovery alone cannot prove runner behavior or the initial fidelity of review bytes.

**Motivation and value.** Safer upgrades and fewer per-alias assumptions. A reviewer should be able to verify that the originally published summary corresponds to the approved saved plan.

**Alternative today.** Fail closed on runtime mismatch. Require operator attestations, immutable private publication and a second artifact read before submission. The workflow still verifies the saved plan.

**Proposal, impact and compatibility.** Reconfirm the capabilities by alias and the review digest contract across the final controller, CLI and runner. Retain the mismatch and stale review tests. Policy Gate stays optional.

**Risk.** Stale declarations, rollout skew and unverifiable integrity if the producer is not trusted. Bind the declaration to the active revision and test rolling upgrades.

## v0.2.0 · Qualification and distribution readiness

Validate the host Scaffolder task queue, protected review and explicit commit publication with two independent real users. Verify existing operations and GitOps proposals against the final controller SHA before extending the release mapping. Keep one controller v0.6.0 runtime contract for all operations.

Complete dual human approval and rejection trials, external onboarding, enterprise identity and host-portal upgrade checks, review dependency findings and validate package names with David. See [qualification](docs/release-0.2.0.md). The [GitHub release workflow](.github/workflows/release.yml) is gated on controller v0.6.0 and an explicitly qualified deployment image. GitHub archives and npm publication have independent approval paths.

After both npm packages are actually public, verify install from a clean supported app, Apache-2.0 attribution, repository links, screenshots and frontend/backend documentation. With separate maintainer authorization, follow [Backstage Add to Directory](https://backstage.io/docs/plugins/add-to-directory/). Prepare one entry under `microsite/data/plugins/iacstack.yaml` in an upstream contribution. Include title, author, URL, one category, concise description, documentation, frontend npm name, date and only licensed icons. Run the upstream verification script and request review. No upstream submission is part of this integration.

## v0.2.0 · CLI and API retry trace

**Finding.** In the [pinned CLI status projection](https://github.com/iacstack/iac-stack-controller/blob/af0d649836f501a9d2e931a20eec309da84dc689/internal/cli/status.go), `execution.attempt` is absent. After both Kind retries, CLI and API agreed on the new UID, sequence 2, closure and blocked reason. Stack execution and retry record both reported attempt 1 via the Kubernetes API.

**Impact and option for David.** Operators comparing status JSON with the portal can verify the UID but cannot use that field to confirm the attempt. The portal already reads the authoritative API. Document this difference or consider an optional attempt number in CLI JSON for direct comparisons. Preserve absent versus zero and check existing consumers before changing the output schema. No controller, CRD or CLI change is required for this release.

## v0.3.0 · Public outputs in development

The [web server example](docs/golden-path-085.md) connects `nginx.host` to `ec2.private_ip` through a declared same-namespace dependency. Preview and Git carry the reference. The verified native workflow publishes public values and the Controller resolves them. Arbitrary expressions, secrets and external value stores remain out of scope.

**Acceptance.** Verify the exact runtime and workflow versions, Git review, managed approval, typed handoff, failed and stale publication, resume and reverse teardown in an authorized environment. Verify that the portal exposes declared public data only to authorized operators. Local fixtures do not certify live behavior.
