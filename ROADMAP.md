# IaC Stack for Backstage roadmap

These milestones describe plugin scope without committing to release dates. v0.3.0 is published and targets Controller 0.8 compatibility; native composition for Controller 0.8.5 is documented in [ADR 0012](docs/adr/0012-public-output-composition.md). The next prioritized scope is v0.4.0 below. Features that depend on other products stay unavailable until the relevant contracts and runtime versions are verified. Older development milestones remain historical.

## v0.4.0 · Adoption, usability and operational clarity (maintainer-prioritized)

**Baseline:** [v0.3.0 is published](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.3.0); Controller v0.8.5 is the currently tested compatibility baseline. The [LAB-005 evidence](https://github.com/iacstack/iacstack-labs/blob/1fca10b26b7522455c488652180f2f314f322938/reports/LAB-005/web085-281509.md) and [empty-catalog adoption walkthrough](https://github.com/iacstack/iacstack-labs/blob/1fca10b26b7522455c488652180f2f314f322938/reports/LAB-005/adocao.md) demonstrate the Web Server path in EKS/Argo, including typed references, recovery, idempotence and manual Git synchronization. Automatic Argo CD sync, independent reviewer/tenant tests and Tekton were not established by that run. This scope is a design priority, not a claim that v0.4.0 is implemented or a commitment to publish automatically. Keep the Controller unchanged for this plugin release; align with the planned Controller v0.8.7 contract and verify backwards and forward compatibility as defined in section J.

### A. Catalog and registration after Git review

- Begin with an empty catalog and existing VPC, EC2 and Ansible modules; make creating the first capability obvious. Platform engineers author capability definitions and Golden Paths, review manifests, and propose them through the existing trusted Scaffolder action.
- Make reviewed capabilities/Golden Paths discoverable after an authorized, verified Git review and registration/refresh, without manually maintaining a second per-definition registry, editing runtime configuration or restarting the portal on every publication. Use approved catalog locations and authorized sources/workflow bindings; do not discover arbitrary repositories, trust an unreviewed PR, execute code to infer schemas or silently move an immutable version pin.
- Reconcile approved manifests by verified repository, path, commit, digest and authorized destination. Preserve version and metadata equality, visibility, scoped backend access and explicit trust decisions. Revoked/invalid/stale or ambiguous entries remain unavailable with an actionable reason. Keep a supported manual registration path for installations without automatic refresh. Never confuse merged Git content with cluster sync or execute/apply it from catalog discovery.
- Acceptance: start empty, propose VPC/EC2/NGINX capability definitions, merge through authorized independent review, refresh and discover all three without a portal restart or duplicate registration; publish a composed Golden Path, confirm existing pin stability, and test invalid/mismatched/revoked/unreviewed catalog entries and cross-scope isolation.

### B. Golden Path Studio

- Preserve platform-engineer ownership of dependencies and explicit typed input/output bindings. When a dependency is selected, suggest available compatible outputs by exact name and type first; compatible type alone is not proof of semantic equivalence. Suggestions require confirmation and never override existing choices or bind silently.
- Highlight missing required inputs, broken edges, ambiguous outputs and unbound fields. Distinguish dependency/order from data binding. Preview final stack names, input types, effective parameters, manifest paths and the graph before proposal.
- Keep roles/scope and immutable version pins as in v0.3.0. Test VPC→EC2→NGINX with five typed bindings (string, array, object), same-type ambiguous examples, invalid/cyclic graphs, and user confirmation; compare preview to the exact proposed manifests. Avoid a separate renderer or an AI requirement.

### C. Squad form and early validation

- Display a single consumable capability or Golden Path with only intended squad-editable inputs. Honor required/default, constraints, typed JSON, permitted enum/range/pattern, and destination rules; expose errors with actionable messages before opening a Git PR. Preserve explicit zero, false, arrays, objects, fixed and inherited values.
- Revalidate on the backend and trusted Scaffolder action even when the UI is bypassed. Keep module source, workflow and platform-owned values under the reviewed definitions, not squad-controlled. Do not grant arbitrary cluster mutation, direct runner apply, automatic merge or approval. The explicit, separately authorized Kubernetes intent-submission mode in section L is distinct from execution approval.
- Acceptance: complete the real web-server request from the squad view and create exactly the expected files; reject invalid instance type, missing required field, malformed/destination-conflicting stack name, stale pins or forged inputs before any SCM write. Verify the squad does not see engineer-only configuration or privileged review actions.

### D. Request progress, GitOps and Operations

- Fix LAB-005's task status remaining "Aguardando revisão" after the Git PR had been merged. Show a verified proposal receipt and link ("PR criado"/"PR created"), latest observed Git PR status, reviewed/merged commit, synchronization status/revision if observable, then actual IaC Stack execution and approval/verification state. Distinguish created, open, merged, closed/rejected, unknown, and unavailable; represent timestamps and freshness, never infer sync or provisioning from merge alone.
- Where GitOps is not installed or cannot be observed, show the responsible next step and verified commit separately. Don't create a new synchronizer or bypass review; use authorized SCM/GitOps and Controller data only. For explicitly configured non-GitOps submission, follow section L. Respect tenant/backend grants, never disclose hidden links or metadata, and avoid conflating errors and unknown observations.
- This is the preferred narrow first pilot of the generic delivery process once activated: receipt/PR status clarity only. Subsequent work remains in this roadmap, no publication or EKS execution implied by the pilot. Test merged, open, closed, inaccessible, stale, no-GitOps and real sync evidence separately, and preserve existing Operations, Change Review and retry authorization behavior.

### E. Installation and host configuration

- Improve the install/configuration guide for the frontend/backend Scaffolder host, trusted Git integrations, catalog locations, authorized workflow bindings, target namespaces, identity/group mapping, separate read/decision grants, and persistent task database. Distinguish a logged-in user from membership in a squad. Explain private Git credentials (server-side secret/reference only), avoid exposing tokens, and give precise errors for missing SCM integration, forbidden reads and registration conflicts.
- Review the LAB-005 503, 409, 403, repeated login and lost task issues; distinguish actual plugin defects from configuration or ephemeral host behavior. Provide one simple, repeatable host setup and a troubleshooting path instead of hiding them in a monolithic script. Keep existing docs paths and released 0.3.0 installation usable.
- Test a cold install with existing modules and no offers, session consistency between portal and task view, persistent tasks after restart/rollout, denied scope, Git read/write separation, approved destinations and a complete human-style request. Use screenshots showing platform designer and squad separately, with sanitized data. EKS is optional and requires independently authorized scope; Kind/fixture checks are the default development qualification.

### F. English and Brazilian Portuguese, configurable vocabulary

- Deliver English (EN) and Brazilian Portuguese (PT-BR) for all plugin user-facing surfaces: navigation, catalog/studio, squad forms, Operations, Change Review, statuses, empty states, validation/error messages, tooltips, buttons and help. Honor Backstage host locale where available, supply a clear locale choice when appropriate, and persist only the user's non-sensitive preference. Reuse the host's i18n mechanism supported by the actual plugin version; do not translate API identifiers, enum/storage values, schema keys, source/CLI outputs or user-authored content automatically. Fallback to English without broken keys.
- Product terminology: **Capabilities / Capacidades** and **Golden Paths** are the default display labels, replacing the default "Offerings / Ofertas" wording in all new user-facing surfaces. Allow the platform administrator to configure the display name (singular/plural and per supported locale) for the capability concept, so organizations can use their own vocabulary. Retain historical offerings IDs, paths, reviewed files, YAML/API fields, filters, links and programmatic contracts; this is a presentation/configuration change, not a resource rename or data migration. Preserve Golden Path terminology and translate surrounding UI prose appropriately.
- Acceptance: switch EN/PT-BR and verify all core journeys, missing translation fallback, locale persistence, long labels, accessibility, and custom vocabulary consistently across designer, catalog and squad. Verify existing pinned offering and Golden Path definitions render unchanged and legacy links/configuration continue working.

### G. Four visual theme choices

- Provide a small, clear theme selector for the IaC Stack plugin: **Light (White)**, **Dark**, **Blue** (existing brand accent, default current look), and **Red** (substitute a professional red accent inspired by the Santander red palette without copying its logo, wordmark, assets or implying endorsement). Blue and Red should be the same coherent light/accent layout using the corresponding accent; do not create four unrelated designs. Light/Dark are conventional accessible neutral modes. Final color tokens should be reviewed against the existing UI.
- Use Backstage/MUI theming and shared tokens instead of hardcoding colors component by component. Make this a plugin-scoped preference; integrate with the host's existing Light/Dark settings where appropriate and supported. Do not unexpectedly recolor other Backstage plugins or the host navigation; host-wide themes require explicit host configuration. Respect a supported system/host default while retaining the existing Blue experience when no preference is set. Persist a user's selection independently, with reset and accessible labels/keyboard interaction.
- Check contrast, focus, disabled, hover, selected, status colors, tables, inputs, cards, charts/topology, dialogs, code/previews and responsive layouts in each theme and both languages. Semantic success/error/approval/drift status must remain distinguishable regardless of accent and never rely only on color. No changes to data, authorization or workflow behavior. Provide a small screenshot comparison for maintainer review before release.

### H. Delivery and acceptance

- Follow the generic project delivery lifecycle, with qualification, design, implementation, smoke and contract tests, complete applicable Kind checks, deterministic frontend/backend npm archives, and the plugin's real entry points. Review compatibility with Controller 0.8.5 and 0.8.7 per section J; use approved fixtures during parallel development and qualified actual artifacts before a support/release claim. Preserve v0.3.0 compatibility, package identities, host integration, RBAC, typed composition, Git review and approval integrity. Optional EKS validation is not automatic, and no paid capacity is assumed.
- Publish evidence and update bilingual installation/usage docs and changelog. Qualify with the same exact candidate artifacts; production publication, npm registry, Marketplace submission and any externally visible promotion remain separate authorized decisions.

### I. Independent audiences for capability consumption and Golden Path composition

**Goal:** let each organization choose who may discover/request a capability directly, who may compose it into a reviewed Golden Path, and who may request the Golden Path itself. No hardcoded organization hierarchy, fixed squad/platform roles or cloud-specific classification; reuse trusted authenticated user/group grants and host policies.

**Current v0.3.0 limitation:** [central catalog grants](docs/central-catalog.md) use `catalogVersions` to restrict exact registered versions per subject. The [catalog resolver](plugins/backend/src/catalog.ts) currently requires a Golden Path and every child capability to be reachable under those grants. This couples child visibility/individual consumption to composed consumption. A restricted group can already get a narrower catalog, but an authorized composite request cannot independently distinguish internal-only components from standalone products.

- Separate **individual consumption/discovery** (which trusted subjects may see and request a specific capability as a standalone catalog item) from **composition** (which trusted platform authors, reviewed paths and destinations may use that exact pinned capability). The Golden Path has its own authorized direct audience, separate from both controls. Model authorization of the complete reviewed composition and exact child pins explicitly; a path grant must not imply arbitrary child discovery, direct requests or authority to compose a new graph.
- Support organization-defined authenticated groups or users, restricted destinations and explicit per-version publication policy. A capability can be internal to composition only; directly consumable by only specified groups; directly consumable by multiple authorized squads; or used both ways. A Golden Path can target one group, multiple teams or all explicitly authorized consumers. Empty audiences expose nothing. Keep default publication safe: new definitions are not directly discoverable/requestable until an authorized audience is configured. Preserve existing v0.3.0 behavior for existing registrations through explicit backward-compatible mapping without silently granting a new permission; review and migrate old grants deliberately.
- Examples: a VPC capability can be used only within an approved Golden Path or bootstrap and never appear as a separately requestable squad item; platform engineering can consume the EKS capability directly while application squads cannot; squads can consume an approved Web Server/app path that uses internal network and compute capabilities without being entitled to consume those children separately. The path's exposed inputs and generated manifests remain reviewable according to its existing authorization model, with internal implementation details omitted from standalone search and discovery. Do not hide required review evidence or claim sensitive information is hidden if it is present in manifests the requester is permitted to inspect.
- Enforce the distinction in the backend and trusted Scaffolder action, not merely frontend visibility. Design search, catalog listing, facets, counts, details, direct ID lookup, simulated forms, suggestions, preview, submission, cached results and link handling must enforce the relevant grant and caller scope before returning data. No restricted metadata or counts through indirect discovery; the path's deliberately published description and necessary reviewed manifest content are not an unrestricted child access grant. Keep exact approved version/digest, destination, context, input/output schema, separation of duties, scoped SCM write and existing Git review/Controller execution boundary. Revocation or mismatch of a child composition authorization, exact pin, destination or path audience fails closed; do not silently fall back to another capability/version or allow a user to supply a different child.
- Acceptance: exercise three real identities/group configurations (platform designer/consumer, application squad A, squad B), including a composition-only VPC, a platform-only EKS, and approved paths allowed to only one or multiple squads. Confirm authorized path preview and request with internal children, denial of direct child search/details/preview/submit and unauthorized composition, audience/destination changes, permission revocation and stale preview, missing/changed pins, deny-by-default new definitions and preservation of legacy reviewed pins/grants. Confirm no metadata leak via search counts, facets, suggestions, caches or direct API/action calls, and no new direct execution/approval permission; intent submission under section L is separately configured and authorized. Document the controls with bilingual examples and make them easy for administrators to configure without code changes.

### J. Controller 0.8.7 compatibility and coordinated delivery (maintainer priority, 2026-12-28)

The maintainer wants Backstage v0.4.0 and Controller v0.8.7 developed approximately in parallel. The plugin release must account for the forthcoming Controller changes, while keeping v0.8.5 compatibility. Use the [Controller v0.8.7 roadmap](https://github.com/iacstack/iac-stack-controller/pull/179) as a design input, not proof of implementation. Track the exact accepted contract, schema and candidate revisions as they evolve.

- Maintain a two-version compatibility matrix: released Controller v0.8.5 and qualified v0.8.7, with both served API versions where applicable. Detect/discover actual served CRDs and runtime capabilities rather than inferring support from a version string. Preserve existing alpha intent, workflow and authorization semantics, immutable pins, typed input/output composition and deployed stack identity. Do not require migration or recreate objects merely to use the plugin.
- Align schema validation, authoring/import/preview, manifest generation and runtime reads with the v0.8.7 contract once approved: optional source root path (omit or explicit root only as contract permits), canonical `workflowRef` and accepted `pipelineRef` alias when supported, compatible typed inputs/outputs/inputRefs, request/status semantics, conditions and independent drift/approval/attempt observability. Keep canonical `workflowRef` for generated legacy-compatible intents by default; never infer an engine from the alias. Support legacy workflows and native Argo/Tekton profiles according to actual controller capabilities and supported scopes. Do not force a new workflow, runner image or provider version on a user.
- Consume actionable diagnostics, verified effective tool version/source revision and other new execution evidence only if exposed through a stable, authorized Controller/runner contract; absence is unknown/unavailable, not error or false assurance. Do not invent unsupported API fields or widen RBAC. CLI UX changes alone are not a requirement to call the CLI from the plugin.
- Include exact compatibility fixtures and contract tests for the two versions, mixed alpha/beta lifecycle, historical definitions, new optional fields, native and legacy registration, input/output binding, status/diagnostics and governance. Validate plugin frontend/backend packages against a real compatible v0.8.5 Kind deployment and a qualified v0.8.7 candidate/release; record exact artifacts, revisions and outcomes separately. Test backwards compatibility, including explicit legacy mode/unsupported beta behavior. Do not claim support based on proposals or mocks.
- Develop in parallel using versioned interface fixtures; revisit G1/scope and affected implementation/tests when the Controller's design/contract changes. Coordinate release order so v0.4.0 is not marked as supporting v0.8.7 until its actual contract/artifacts and interoperability are verified. If v0.8.7 is delayed, report the remaining compatibility blocker for a maintainer decision rather than implicitly publishing incomplete support. Separate release approvals, no Controller changes from this plugin work and no AWS/EKS or paid infrastructure without authorization.

### K. My Requests, squad ownership and approval visibility (maintainer priority, 2026-12-29)

**Evidence:** in the local Backstage v0.3.0 + Controller v0.8.5 Kind adoption lab, the platform received two squad requests and the Argo plans awaited approval. The consumer could follow the immediate submission but lost that view on navigation. A local-only portal adaptation did not change the official plugin. This extension makes the complete request journey a first-class feature of v0.4.0.

- Add **My Requests / Minhas solicitações** to the consumer navigation. Show owned requests and, where an authenticated organization-defined squad/group grant permits, requests belonging to that squad. Use trusted Backstage identity and group membership (e.g. payments, XPTO), not browser-supplied names, namespace labels, hardcoded roles or self-assigned groups. Record the requester and authorized owning group at submission; independently enforce current membership and per-destination permissions on list, detail, timeline, outputs, links and counts. Explicitly resolve multi-group membership against the authorized destination; no cross-group visibility. Do not automatically extend permissions from a request to other operations or approvals.
- Persist request identity, originating capability/Golden Path and version, immutable submission reference, destination, child stack identities and timestamps in the supported Backstage backend persistence layer. A request exists independent of a transient browser, session, Scaffolder task or workflow attempt. Preserve known legacy receipts where safely correlatable; never invent ownership or success. Support history and filters; show summary and per-child timeline for multi-stack requests.
- Distinguish request received, review/PR and GitOps sync (when configured), accepted by cluster, planning/checking, approval pending (which step and next action), approved, rejected, applying, verified/completed, failed, unknown/unavailable, and waiting for dependencies when supported by authoritative observations. Display actual controller/engine evidence, refresh time and safe readable errors, approved outputs only. Keep execution status separate from Git review and plan decision; no fake state, no inference from a mere PR merge or API submission.
- Platform **Change Review** must show the authorized queue, exact current plan or check, policy evidence, CHG if policy requires, approve/reject and actual resulting execution feedback. Requesters see approval state without gaining decision rights. Separate configured requester, designer, reviewer and operator permissions; reviewer need not be a platform administrator and may be a designated group. Reuse existing approval integrity and ownership model; no blanket approval, stale-plan reuse or automatic bypass. Preserve manual, automatic/policy-governed and no-manual-approval workflows. Operations retains authorized fleet view.
- Acceptance: two independent squad groups, a requester and a separately authorized reviewer; submit single and composite requests, reopen/relogin/restart portal, track pending and completed requests by group, independently approve and reject, verify both manual and non-manual paths, check multiple child states and isolation. Include meaningful empty/denied/unknown states, EN/PT-BR, all four themes, real Kind Argo and Tekton with 0.8.5 and 0.8.7 per J.

### L. Configurable Kubernetes API submission without GitOps

**Goal:** run the same approved catalog and Golden Path request flow in Kind labs or installations that deliberately do not use GitOps. Existing Git/PR submission remains supported and default for legacy configurations.

- Provide explicit administrator-configured per-destination submission modes: reviewed Git proposal/GitOps, or opt-in direct Kubernetes intent submission. Only present modes that the platform administrator has authorized for that user/group and target. Both use the same catalog, renderer, typed input validation, immutable pins, tenant ownership, reviewed definitions and request history; no automatic fallback when Git or API fails. A GitOps delivery failure is not permission to bypass Git review. Direct mode need not require a GitHub token or repository used for delivery; module/source availability remains a separate requirement. Support platform-approved preloaded catalog definitions without a GitOps delivery repository or external SCM credentials.
- Direct mode submits only the product's supported, validated declarative intents to explicitly authorized Kubernetes targets, using an appropriately scoped backend identity and destination policy. No arbitrary command, resource or cluster access, broad permissions, direct Terraform/Ansible execution, privileged mutations or implicit overwrite of existing resources. Preserve authoritative Controller reconciliation, workflow-defined checks, policy and approval; creating an intent is not approving its plan. Keep the scope and mode visible in preview and confirm the intended request, including the destination. Platform-defined review rules remain enforceable.
- Provide durable submission receipts, correlation with controller resources, duplicate-request protection and clear partial/uncertain outcomes; do not claim all child intents were created without evidence or automatically retry a potentially accepted request. Reuse the same My Requests and Change Review flow from K, with no fictional Git/PR step in direct mode. No new Controller feature assumed, and no changes to production GitOps default or existing runtime permissions.
- Acceptance: real Kind with no GitOps delivery integration and no SCM write credentials, explicit opt-in direct destination, approved single capability and composed Golden Path, expected intents created, plan/check visible to squad, authorized reviewer decision, final verification; prove failure/unknown and duplicate handling, unauthorized targets and disabled mode, no cross-group disclosure, legacy Git path and no auto-fallback. Exercise Argo and Tekton and Controller compatibility per J. Provide simple bilingual lab and production-mode configuration guidance.

**Delivery note:** Sections K–L revise scope after the existing v0.4.0 R2 candidate's local qualification. Re-triage and update Design/G1 before implementation; preserve the R2 candidate and evidence. Independently qualify affected journeys against the new exact candidate, including real Kind and actual Controller compatibility; do not claim release readiness based on the local v0.3.0 lab. No AWS, paid runners, release publication, or additional repositories authorized by this roadmap.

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

## v0.3.0 · Public outputs (historical design and acceptance)

The [web server example](docs/golden-path-085.md) connects `nginx.host` to `ec2.private_ip` through a declared same-namespace dependency. Preview and Git carry the reference. The verified native workflow publishes public values and the Controller resolves them. Arbitrary expressions, secrets and external value stores remain out of scope.

**Acceptance.** Verify the exact runtime and workflow versions, Git review, managed approval, typed handoff, failed and stale publication, resume and reverse teardown in an authorized environment. Verify that the portal exposes declared public data only to authorized operators. Local fixtures do not certify live behavior.
