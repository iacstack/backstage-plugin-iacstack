# Authorized Scaffolder workflows · 0.5 development contract

[Português (Brasil)](pt-BR.md#configurar-o-destino) · [Squad walkthrough](backstage-050.md#request-and-track) · [Upgrade](requests.md#host-migration)

[ADR 0030](adr/0030-authorized-scaffolder-flows.md) adds one opt-in path to [tracked catalog consumption](requests.md). The platform selects one route for each destination in the same backend and frontend packages. The requester reviews files, confirms once and follows the order in My Requests. No fallback, direct apply, automatic merge or new provider peer.

| Platform choice | Executor | Meaning of the receipt |
| --- | --- | --- |
| `provider: github` or `provider: gitlab` | [Existing optional Backstage modules and host integrations](scm.md) | PR or MR with independent repository verification. Keep the existing peer, read, branch and partial-write protections. |
| `publishing.contract: scaffolder-flow/v1`, no provider | A reviewed template already operated by the host | Explicit creation according to the workflow. No IaC Stack provider-specific reader, writer or destination lookup. This cannot attest remote diff or branch state. |
| Existing `registered` v1 | Existing host writer and independent reader | Original proof contract and historical read identity. No implicit conversion. |

## Configure the catalog

Start with [central-catalog.yaml](../examples/central-catalog.yaml) and [authorized-flow.yaml](../examples/authorized-flow.yaml) in an isolated copy. These are backend fragments. The sample registry is empty and the policy is expired on purpose.

1. In the catalog with `id: platform`, replace `destinations` with the example list. Keep only reviewed destinations and list those IDs on the grant. For `web-github` and `mobile-gitlab` use the [optional peers and read access](scm.md#migrating-a-host-to-050) and the protected [golden template](../examples/golden.yaml). Use the host's existing template for `payments`.
2. Replace the catalog's `grants` in this isolated example with the following tracked rule. Set the actual user and approved version. The offering remains unavailable until registered with reviewed pins. Grant `iacstack.consume` and `iacstack.requests.readOwn` in host policy.

```yaml
grants:
  - id: checkout
    subject: user:default/ana
    mode: consume
    catalogVersions: [Offering/queue/v1]
    destinations: [web-github, mobile-gitlab, payments]
    history: { own: true, group: false }
```

3. Under [`iacstack.requests`](requests.md#host-migration), place the example's `flowPolicies` beside `tenant` and `writesEnabled`. The destination and its policy must agree on catalog, destination ID, target, template reference, digest and binding revision. Keep the tenant stable. Omit the policy for recipes.
4. Check the expected mapping before enabling anything. For `payments` and a generated resource named `queue`, the default root yields `infra/lab/payments/queue.yaml`. The template receives `project` = `platform/infra`, `target` = `main`, the request ID as `ticket`, the service name as `service` and each file as `changes[].file` and `changes[].text`. With the expired policy a tracked preview must be refused before dispatch.

### Validate the overlay offline

Save the combined example with the disabled journal settings as `/tmp/iacstack-example.yaml`. Use only sample data. From the repository root with [development dependencies](backstage-050.md#try-the-portal-locally) installed, check the same configuration parsers the backend uses.

```sh
node --import tsx <<'JS'
const { readFileSync } = require('node:fs')
const { ConfigReader } = require('@backstage/config')
const { readSettings } = require('./plugins/backend/src/libraries.ts')
const { journalSettings } = require('./plugins/backend/src/requestStore.ts')
const data = require('yaml').parse(readFileSync('/tmp/iacstack-example.yaml', 'utf8'))
const { catalogs } = readSettings(new ConfigReader(data))
const config = journalSettings.parse(data.iacstack.requests)
console.log(catalogs[0].destinations.map(d => d.id), config.writesEnabled)
console.log('Policy expired', Date.parse(config.flowPolicies[0].expires) <= Date.now())
JS
```

For the unchanged three-destination example expect `web-github`, `mobile-gitlab`, `payments`, writes `false` and `Policy expired true`. This checks configuration shape and expiry only. It cannot prove template integrity, access rights or delivery.

## Binding an existing workflow

The Gitea example reuses a template the host already operates. IaC Stack needs no Gitea adapter or destination reader for this receipt. The host must provide the action that actually opens the PR. Use explicit `delivery: git`, omit `provider` and set `publishing.contract: scaffolder-flow/v1`. Verify the source separately, including any reader needed for the catalog or a pinned preloaded package. Preserve runtime, entitlement, ownership and permission checks.

An authorized GitHub or GitLab template can use this route if its contract and host controls match. Set the actual host, target, template, parameter names, result and path. For example, a GitLab workflow may use `kind: MR`, `created: {pointer: /change/state, equals: MR_CREATED}` and `/platform/infra/-/merge_requests/{number}`. These are reviewed mapping values, never request parameters. The contract accepts simple DNS hosts and lower-case owner, repository and branch labels. A template with unsupported inputs or recovery behavior is ineligible.

1. Validate the actual host first. It must restrict dispatch to the delegated backend, protect the resolved template, actions and dependencies through execution, confine the target and files, enforce current write permission, reject direct invocation and replay, check collisions and protect independent review. Test worker restart and queue delay. The policy flags attest these external controls. They do not install them. Leave the binding disabled if any control is missing.
2. Pin the Catalog entity's `spec` as `sha256:` followed by lowercase SHA-256 of compact UTF-8 JSON with recursively sorted object keys and original array order. Use the [fingerprint implementation](../plugins/backend/src/flow.ts) on the resolved JSON. Pin the template by canonical entity reference, use one matching unexpired policy in the same tenant and increment `bindingRevision` on changes. No secret material, mutable action selectors, dry runs or experimental task recovery.
3. The backend regenerates the preview, checks the Catalog template, registers the order and consumes a transactional dispatch claim. It delegates `POST /v2/tasks` to the discovered Scaffolder as the initiating user. Only configured fields are sent. `intent.name` is the validated service, `request.id` the journal ID, `destination.fullName` the owner and repository, and `preview.files` the entire ordered path and UTF-8 content list. The ticket and file mapping are required. Use at most 12 unique files of up to 35,000 UTF-8 bytes each and 192 KiB of mapped JSON in total. The client must not create or associate a task for `dispatchOwner: server`.
4. On detail refresh the initiating user reads the authenticated task and completion events through the backend. Task ID, requester, template, parameters, normalized steps and output definition must match. A single resolved `completion.body.output` of `{"pullRequest":{"created":true}}` is sufficient in the Gitea example. Literal selectors traverse bounded object fields only. Accepted positive values are boolean `true` or the configured `created`, `PR_CREATED` or `MR_CREATED` string of the correct kind. Optional links must exactly match the configured HTTPS origin and project path with a canonical positive integer. Wrong or missing links leave the receipt intact. Responses over 256 KiB and event lists over 1,000 entries are inconclusive.
5. Task completion alone, a log, number or URL never proves review creation. A pre-dispatch refusal allows a fresh preview. Failure after dispatch, a missing response or conflicting evidence keeps the reservation. Check the original task and host audit trail. Never retry automatically. Receipt metadata and hashes survive task expiry once observed. Without a prior observation or sufficient host evidence an expired task remains unconfirmed.

## Check a workflow receipt

For the Gitea mapping, this is the resolved **output** of the authenticated completion event. The host action must report success only after it creates the review.

```json
{
  "pullRequest": {
    "created": true,
    "number": 42,
    "url": "https://git.intra.example/platform/infra/pulls/42"
  }
}
```

Expect **PR created** with **Reported by the authorized workflow** and **View PR**. Remove the number and URL and the boolean still confirms creation. Change the project, add a query string or disagree with the number and the link is omitted. Remove `created` or replace it with the string `"true"` and a successful task alone yields no creation receipt. The platform must check the original task before any further action.

## Independent observations

The optional host-owned `iacstack.requests.observations` array is read on demand from trusted backend config. Refresh it through the host's controlled configuration mechanism. The plugin does not install a webhook or poll a provider on the workflow route. Keep it protected from requesters. Each entry must bind `request`, `destination` and preview `stamp` within the journal tenant. An optional `task` imported from an independently audited dispatch can recover a lost ID only when the original task matches the recorded execution and input. Do not derive these facts from a matching name or an arbitrary object annotation.

- A review snapshot binds that task and review number, current `head` and UTC `at`. Approval or rejection requires a matching `approvedHead`. A separate `merge` carries head, commit and time. A review decision grants no authority over a plan.
- Each admission binds cluster, namespace, kind, name, expected file SHA-256 `digest`, admitted spec fingerprint `admittedSpec`, UID and generation. Require trusted admission evidence mapping the expected bytes to that object, including any reviewed defaults. A separate optional sync record carries its own revision and time. Review and sync snapshots expire after five minutes.
- The backend still checks current request rights, scoped provenance, `observeIntent`, Kubernetes identity, GET permission and runtime. It checks live object identity, content, generation and execution projection. A correlated Controller attempt can progress even if the host supplies no review, merge or sync signal. The existing Composition lab keeps its own profile and parent checks. Its publishing contract is unchanged.

See the [strict observation schema](../plugins/backend/src/flow.ts) and [request tests](../tests/requests.test.ts). These are simulated host contracts. Validate the real installation independently before enabling it.

## Upgrade and stop

Follow the [coordinated journal upgrade](requests.md#host-migration). Stop every old writer, including processes with migrations disabled, before running migration `003_flow_receipts` after 001 and 002. Keep earlier bindings and historical readers available. To disable new workflow sends, remove its policy while retaining destination identity, history grants and the new reader. Preserve outstanding reservations and reconcile by task. Do not run earlier writers against the upgraded journal or discard new receipts during rollback. No stack is converted to Composition.
