# My Requests · 0.5.0 development

This feature is for isolated qualification. Keep [legacy Git setup](design/backstage-0.4.0.md) unchanged until the rollout is reviewed. The Backstage host owns identity, persistent storage, template integrity and authorization. The Controller owns execution. See the [isolated 0.8.7 r3 profile](design/backstage-0.4.0.md#int-087--isolated-r3-qualification) for qualification only.

See [authorized Scaffolder workflows](scaffolder-flows.md) for the alternative to the built-in recipes. In this mode the backend owns dispatch. My Requests separates the creation receipt from optional review and synchronization evidence. Independently correlated execution can be visible without a merge event.

## Consumer journey

[Squad walkthrough and receipt labels](backstage-050.md#request-and-track) · [Guia em português](pt-BR.md#pedir-e-acompanhar)

Open Infrastructure Catalog, select one complete grant and destination, configure the capability or Golden Path and check the owner, transport and names. Confirm once. Follow **My Requests** from the form or open it from the portal later. The backend registers a durable request before dispatch. Only a new registration allows one dispatch. If a response is lost, check My Requests and ask the platform team to reconcile that ID. Do not resubmit. A group reader can follow delivery without a link to another user's task. Polling pauses when hidden or terminal. Manual refresh can record observed receipts without dispatching another task. The default list is personal. Select an authorized group for shared history. Filter by UTC dates, destination ID, transport, delivery status or item such as GoldenPath/web. Use Refresh to recheck a child. A receipt timestamp describes delivery. The Controller observation has a separate time and expires in the view after five minutes.

A PR or MR needs independent review. Merge and sync are separate, optional observations in the portal. Neither proves execution. A missing signal does not prevent independently attributed Controller evidence. For direct delivery an accepted stack may start immediately. A pending plan belongs in **Change Review** with an independent reviewer. A recorded decision can still await delivery. Only a confirmed Controller result can show verification. Unknown or partial results require inspection of each child. Never infer execution from a task or redraw a missing receipt from a name.

In the [Composition lab](controller-profiles.md#isolated-linux-lab), **Intent accepted** confirms delivery of the parent. Execution stays unverified until the Controller and every required child agree. For denied access, ask the platform team to check your scope. For conflicting or stale observations, refresh and ask the team to verify resource identity and generation. For an unavailable observation, refresh or contact the team. Keep the request ID and do not resubmit. These diagnostics omit inaccessible children and their dependency links.

**Delivery history** stays separate from Controller attempts. Expired or unavailable attempts cannot be reconstructed. A history permission denial or disabled history leaves the current authorized observation available.

## Host migration

**0.4 → 0.5 requires a coordinated stop.** Older processes can open the upgraded database with migrations disabled. Neither `migrations.skip`, the Knex lock nor `writesEnabled: false` isolates the database from old writers. A rolling mix of writers is unsafe.

1. **Prepare a recovery point.** Record the tenant, package pair, module, protected templates, configuration, reader identities and migration history. Inventory request IDs, child names, receipts, pending tasks and unresolved effects. Take a consistent database backup with the host's supported tools. Restore it to an isolated database with dispatch and external access blocked. Compare migration records, counts, open IDs and sample histories with the snapshot. Stop here if the restore fails.
2. **Quiesce 0.4.** Block new submissions and confirmations. Drain the queue and account for every in-flight task. Stop **all** old writers, including backend replicas, Scaffolder workers, scheduled maintenance and one-off jobs. Prevent automatic restarts and verify no old writer can reconnect. Resolve ambiguous work or keep it fenced for investigation. Take and verify a final consistent backup at this boundary. Retest recovery of that backup before migrating.
3. **Stage the matched 0.5 host.** Use the same tenant and persistent database across replicas. Protect template ownership, execution, task access and logs. Check authenticated discovery and permissions. Use the [golden template](../examples/golden.yaml) for recipes or the [pinned workflow](scaffolder-flows.md) for its authorized destination. Keep submissions and maintenance disabled. Replace the example tenant with the existing one and choose retention and replay windows covering provider history and restore lag.

```yaml
iacstack:
  requests:
    tenant: sandbox
    writesEnabled: false
    retentionDays: 90
    replayDays: 120
    maintenance:
      enabled: false
      intervalHours: 24
      batchSize: 100
```

4. **Migrate once.** Start a controlled 0.5 backend with migrations enabled. [Startup](../plugins/backend/src/requestStore.ts) applies outstanding Knex migrations in order. Confirm `001_request_receipts`, `002_order_dispatch` and `003_flow_receipts` in `iacstack_migrations`. A host that skips migrations must already have the required tables, columns and records. Stop on any discrepancy.
5. **Reconcile before reopening.** Use My Requests to compare known IDs, owners, child names, receipts and Delivery history with the backup inventory. Match outstanding reservations to original Scaffolder tasks and provider or cluster audit records. Check that a revoked member loses access and a group reader cannot inherit task access. A missing response, old confirmation, expired task or absent link is never a reason to resend. Investigate differences with writes closed.
6. **Resume only after acceptance.** Confirm that all replicas use the new version and the same policy. Require fresh previews for genuinely new requests. Issuing a tracked confirmation needs writes enabled, so test it only in an authorized, isolated rehearsal. Enable submissions and scheduled maintenance separately after the relevant checks. [Current host blockers](release-0.5.0.md#evidence-and-gaps) still apply.

### Access and retention

Add a stable grant ID to a central consume rule. The following rule is for an exclusive direct destination. For Git omit `history.direct` and use the matching [destination IDs](scaffolder-flows.md#configure-the-catalog). Use the real immutable Catalog UID, current UserInfo membership and the live Group's `hasMember` relationship. A personal rule omits `groupUid` and sets `group` to false. Multiple matching consume rules require `scopedGrants: true` and distinct grant IDs. Selection never combines rules.

```yaml
id: web-team
mode: consume
subject: group:default/web
destinations: [lab]
history:
  own: true
  group: true
  groupUid: replace-with-catalog-uid
  direct: [lab]
```

- Grant `iacstack.requests.readOwn` with `iacstack.consume` for tracked submission and `iacstack.requests.readGroup` separately for shared history. Operational `iacstack.requests` retains its old meaning. Keep legacy untracked requests on their task-based path.
- For live progress grant `iacstack.observeIntent`, the matching named scope action and object read access. Outputs additionally need detail, execution and a bound publications target. Keep the [repository reader](scm.md) for integration proofs. For a workflow receipt, the [admission and observation contract](scaffolder-flows.md#independent-observations) permits independently correlated progress without a merge or sync signal. Fleet access is unnecessary.
- Use a different named reviewer in Change Review. Configure `reviewerGroup` with `reviewerGroupUid` in the individual scope. Preserve target UID, generation, integration and runner pins. Register a new child separately. Require current plan evidence and change fields. A prior requester reservation also blocks that person's decision.
- Restrict database and backup access. The journal stores ownership, task identity, hashes, children, receipts and timestamps. It excludes raw inputs, plans, logs, outputs and tokens. Maintenance schedules one global task per tenant to remove bounded batches of expired unused scoped tickets and closed refusals beyond both windows. The maximum batch is 100. Old unscoped tickets remain for inspection and cannot authorize new submissions. Open or uncertain orders stay reserved.
- Only for a proven pre-dispatch failure, an authorized database custodian can use the internal `RequestStore.closeUndispatched` with the ID and SHA-256 of the audit record. It refuses worker claims and invalidates the pending claim before releasing unused names. It has no HTTP route.

## Exclusive lab destination

For Git recipes, keep the Git fields. A host workflow requires explicit `delivery: git`. Never convert a managed namespace. For a new exclusive namespace use delivery `kubernetesIntent`, id, cluster, namespace, context and the exact reviewed nativeRuntime profile from the [composition example](../examples/golden-path-085/app-config.yaml) with actual pins. Omit provider, host, repository, owner and branch on that destination. The policy below represents an external platform attestation. Replace both placeholders. The plugin cannot prove the absence of other writers.

```yaml
policy:
  exclusive: true
  admissionVerified: true
  review: preapproved
  revision: replace-with-64-lowercase-hex-digest
  expires: replace-with-utc-iso-time
```

Require a separately reviewed inventory, default-deny admission rules, dedicated identity per user and create/get on the intended namespaced IaCStack resources only. Allow the required self reviews, deployment read and discovery. Match scope, API, version and deployment digests (0.8.5 baseline), ControllerClaimV1, offering allowlist and engine. The scope must have no Git catalog. Require both iacstack.submitIntent and its individual scope action. The backend checks user and task binding, self identity, RBAC and conflicting rights. Administrative evidence must cover the full role and admission constraints. If every intent needs a PR, or the integration contract disallows this exception, keep Git and omit the intent template.

Only register the protected [intent template](../examples/intent.yaml) for approved evaluation. The action accepts a typed catalog order, stamp and 15-minute confirmation. The backend re-renders, reserves the graph and checks every name before sending. Revalidation precedes each create. Only the initial namespaced alpha IaCStack POST is supported. No update, apply, rollback, alternate transport or retry. Unexpected admitted fields or a lost response leave delivery uncertain. Preserve accepted children, stop and reconcile against authoritative audit evidence.

For offline definitions, keep the source coordinates for provenance and replace remote reads with catalog.preloaded containing a canonical absolute file, digest, UTC expires and reviewed set to true. Mount a regular read-only JSON file of at most 65536 bytes with version `catalog/v1`, revision of 40 lowercase hex digits and files mapping each registry path to exact UTF-8 YAML. Pin the SHA-256 of the file outside it and review all registry pins, audience and module bindings independently. Static consume grants only. No upload, symlink or delivery SCM credential is required for this profile. Runtime module access remains separate.

## API and rollback

Read the list with `GET /v1/requests` using group, since, until, item, destination, mode, status, limit (default 25, maximum 100) and cursor. Open `GET /v1/requests/{id}` for current evidence, `GET /v1/requests/{id}/timeline` for up to 50 delivery events with an exclusive `before` sequence, or `GET /v1/requests/{id}/progress?child={handle}` for a child authorized for that user. Reads require current authorization. Refresh can record newly observed evidence without submitting another task.

Confirm with `POST /v1/requests`, the exact preview payload, stamp and confirmation, and `X-Iacstack-Action: confirm`. Follow the [registration response](../plugins/backend/src/requests.ts) and [HTTP status](../plugins/backend/src/router.ts).

| Response | Client action |
| --- | --- |
| HTTP 201 and `dispatchAllowed: true` | Start the protected template once. Associate the verified task ID via `POST /v1/requests/{id}/task` with the same header. The processing worker may bind first via delegated `POST /v1/internal/requests`. |
| HTTP 200, `dispatchOwner: server`, `dispatchAllowed: false` | The backend owns workflow dispatch, including on the first confirmation. Open the request. Never create or associate a task from the browser. |
| Replay without dispatch permission or lost response | Look up the original ID. Do not repeat the submission. |

The optional target reviewContext comes from a protected platform report. Pin uid, generation, workflowUID, nodeID, planID and the exact reviewDigest if present. Only a live match can add a requestId (UUID), squad (canonical Group) or risk (low, medium, high, critical) to Change Review. Every decision still requires its own confirmation on the current plan.

### Rollback limits

First block new submissions and stop writers again. Preserve the upgraded journal, migration records, audit trail and pending reservations. To suspend a host workflow, withdraw its policy while retaining the destination, history grants and compatible reader. Reconcile already dispatched tasks independently.

There is no supported in-place down migration. Never point 0.4 writers at the upgraded database. A return to 0.4 requires a verified pre-upgrade restore with its matching plugin pair, module, templates and configuration. Reconcile all effects since the snapshot first. Restoring the database cannot undo remote reviews or cluster changes and may hide newer receipts. If any effect remains uncertain, stay closed with a compatible reader and recover forward. Never delete resources or replay orders to compensate. Keep direct namespaces outside legacy delivery.

### Timeline compatibility · QA-01

The plugin continues to use the host's Backstage DatabaseService and its existing Knex client. Keep the current database configuration and migration history. The timeline query needs no new database. Apply the journal migration above before using the 0.5 pair. Follow the [coordinated stop](#host-migration) and [rollback limits](#rollback-limits). A first page has no sequence bound. Subsequent pages use the last returned sequence as an exclusive upper bound and return up to 50 events in descending order. A cursor larger than the stored sequences can still return the first page.

For maintainers, npm test runs the SQLite regression by default on Node 24. To exercise the same request tests on a disposable PostgreSQL instance, set PGHOST, PGUSER and PGDATABASE for a test role allowed to create temporary test schemas. Run the following from the repository root with dependencies installed. Each fixture creates a unique schema and removes it at teardown. These settings apply only to the test process.

```sh
IACSTACK_TEST_PG=1 node_modules/.bin/tsx --test tests/requests.test.ts
```

Check the list, open a request in My Requests, then refresh and page through Delivery history. Verify that removing the group grant denies the same link.
