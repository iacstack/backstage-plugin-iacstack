# My Requests · 0.5.0 development

This feature is for isolated qualification. Keep [legacy Git setup](design/backstage-0.4.0.md) unchanged until the rollout is reviewed. The Backstage host owns identity, persistent storage, template integrity and authorization. The Controller owns execution. See the [isolated 0.8.7 r3 profile](design/backstage-0.4.0.md#int-087--isolated-r3-qualification) for qualification only.

See [authorized Scaffolder workflows](scaffolder-flows.md) for the alternative to the built-in recipes. In this mode the backend owns dispatch. My Requests separates the creation receipt from optional review and synchronization evidence. Independently correlated execution can be visible without a merge event.

## Consumer journey

Open Infrastructure Catalog, select one complete grant and destination, configure the capability or Golden Path and check the owner, transport and names. Confirm once. Follow **My Requests** from the form or open it from the portal later. The backend registers a durable request before dispatch. Only a new registration allows one dispatch. If a response is lost, check My Requests and ask the platform team to reconcile that ID. Do not resubmit. A group reader can follow delivery without a link to another user's task. Polling pauses when hidden or terminal. Manual refresh reads status only. The default list is personal. Select an authorized group for shared history. Filter by UTC dates, destination ID, transport, delivery status or item such as GoldenPath/web. Use Refresh to recheck a child. A receipt timestamp describes delivery. The Controller observation has a separate time and expires in the view after five minutes.

A PR needs independent review. A merge needs separate synchronization evidence. For direct delivery an accepted stack may start immediately. A pending plan belongs in **Change Review** with an independent reviewer. A recorded decision can still await delivery. Only a confirmed Controller result can show verification. Unknown or partial results require inspection of each child. Never infer execution from a task or redraw a missing receipt from a name.

In the [Composition lab](controller-profiles.md#isolated-linux-lab), **Intent accepted** confirms delivery of the parent. Execution stays unverified until the Controller and every required child agree. For denied access, ask the platform team to check your scope. For conflicting or stale observations, refresh and ask the team to verify resource identity and generation. For an unavailable observation, refresh or contact the team. Keep the request ID and do not resubmit. These diagnostics omit inaccessible children and their dependency links.

**Delivery history** stays separate from Controller attempts. Expired or unavailable attempts cannot be reconstructed. A history permission denial or disabled history leaves the current authorized observation available.

## Host migration

1. Install matching frontend, backend and Scaffolder module builds with identical protected catalog settings, the [updated golden template](../examples/golden.yaml), enabled permissions and authenticated plugin discovery. Restrict template ownership, task access, task logs and action invocation. Require canonical user identities and current UserInfo plus Catalog Group hasMember evidence. Ensure Catalog identity freshness before activation.
2. Back up the plugin database. Use a stable tenant and persistent database shared by replicas. Start with a protected configuration like the following. Choose retention and replay windows covering provider history and restore lag.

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

3. Startup applies Knex migrations 001_request_receipts, 002_order_dispatch and 003_flow_receipts with its migration lock. With migrations.skip the tables and migration record must already exist. Database failure blocks tracked submission. Retain backups and restrict SQL access. The journal stores owner and actor references, task identity, hashes, child graph, receipts and timestamps. Inputs, plans, logs, outputs and tokens stay outside it. After migration, enable maintenance to schedule one global Backstage task per tenant. It removes up to the configured batch of expired, unused tenant tickets and closed refusals beyond both windows per pass. The maximum batch is 100. Old unscoped tickets cannot authorize new submissions and are retained for operator review. Open and uncertain cases remain reserved for human review. Database integrity and backup access are host responsibilities. No automatic backfill. A failed task or expired ticket does not prove that no effect occurred. Freeze submissions and preserve these rows and claims for reconciliation against task, provider and cluster audit evidence. For a proven pre-dispatch failure only, an authorized database custodian may use the internal RequestStore.closeUndispatched method with the request ID and SHA-256 of the external audit record. The transaction invalidates the pending claim and releases unused names while retaining history. It refuses any worker claim. This method has no HTTP route. A manual child refresh accepts only the opaque handle from the current request under the same user.
4. Add a stable grant id to a central consume rule. Example fragment for a new lab destination follows. Remove direct entries for Git. Use the real immutable Catalog UID. A personal user rule omits groupUid and sets group to false. Multiple matching consume rules require scopedGrants set to true on the catalog and distinct grant IDs. Selection never combines rules.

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

5. Grant iacstack.requests.readOwn with iacstack.consume to submit tracked requests. Grant iacstack.requests.readGroup separately for the shared view. Operational iacstack.requests retains its old meaning. Receipt access grants no task access. For live direct status grant iacstack.observeIntent and a matching named scope action with object read access. Outputs additionally require detail, execution and a bound publications target. Git correlation requires the [registered reader or compatibility reader](scm.md), protected mapping and provenance grants. For live Git progress allow observeIntent and exact object reads. The approved task, head, merge, manifest, UID, generation and sync evidence must agree. The progress view does not require fleet access. Legacy instance, environment, scoped and untracked Git paths retain task tracking. Keep the standard /iacstack mount for template links.
6. Use a different named account for Change Review. For group delegation set reviewerGroup and reviewerGroupUid together in the reviewer's individual scope grant. Preserve the target UID, generation, integration and runner pins. A new child needs a separately reviewed target registration. Require plan evidence and required change fields. A former requester's recorded reservation also blocks their decision. Do not grant reviewer rights to a consumer, designer or operator.
7. After independent checks enable writes for the tested installation only. Review source, policy and deployment changes across all replicas together. The status of this candidate does not authorize activation.

## Exclusive lab destination

Keep Git fields and omit delivery for normal Git. Never convert a managed namespace. For a new exclusive namespace use delivery `kubernetesIntent`, id, cluster, namespace, context and the exact reviewed nativeRuntime profile from the [composition example](../examples/golden-path-085/app-config.yaml) with actual pins. Omit provider, host, repository, owner and branch on that destination. The policy below represents an external platform attestation. Replace both placeholders. The plugin cannot prove the absence of other writers.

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

GET /v1/requests accepts group, since, until, item, destination, mode, status, limit (25 by default, maximum 100) and cursor. GET /v1/requests/{id} resolves current evidence. GET /v1/requests/{id}/timeline returns up to 50 authorized delivery events with before as an exclusive sequence. All reads require current authorization. POST /v1/internal/requests is restricted to delegated Scaffolder calls tied to a processing task. The browser confirms via POST /v1/requests with the exact preview payload, stamp and confirmation and header X-Iacstack-Action set to confirm. Only HTTP 201 with dispatchAllowed permits calling the protected Scaffolder template. A replay returns HTTP 200 without a dispatch grant. POST /v1/requests/{id}/task with the same header associates a verified task ID. The worker may bind first. GET /v1/requests/{id}/progress?child={handle} refreshes one authorized child. Delivery history and current remote observations have separate timestamps.

The optional target reviewContext comes from a protected platform report. Pin uid, generation, workflowUID, nodeID, planID and the exact reviewDigest if present. Only a live match can add a requestId (UUID), squad (canonical Group) or risk (low, medium, high, critical) to Change Review. Every decision still requires its own confirmation on the current plan.

To roll back, stop new submissions, preserve the journal, review pending attempts and reconcile the backup window. Restore a matched plugin pair, templates and frozen configuration. Keep direct namespaces outside legacy delivery. Never discard receipts or delete stacks to compensate. Qualify SQLite and PostgreSQL recovery, two real groups, SCM, signed delegation, Kind and both engines before rollout. Run npm test and, after build, CHROME=/path/to/chromium node lab/requests-browser.mjs for local checks.

### Timeline compatibility · QA-01

The plugin continues to use the host's Backstage DatabaseService and its existing Knex client. Keep the current database configuration and migration history. The timeline query needs no new database. Apply the journal migration above before using the 0.5 pair. Drain 0.4 workers and freeze their confirmations before upgrading. Keep a consistent pre-migration backup for rollback, reconcile later reservations first and never run a 0.4 writer on the upgraded database. A first page has no sequence bound. Subsequent pages use the last returned sequence as an exclusive upper bound and return up to 50 events in descending order. A cursor larger than the stored sequences can still return the first page.

For maintainers, npm test runs the SQLite regression by default on Node 24. To exercise the same request tests on a disposable PostgreSQL instance, set PGHOST, PGUSER and PGDATABASE for a test role allowed to create temporary test schemas. Run the following from the repository root with dependencies installed. Each fixture creates a unique schema and removes it at teardown. These settings apply only to the test process.

```sh
IACSTACK_TEST_PG=1 node_modules/.bin/tsx --test tests/requests.test.ts
```

Check the list, open a request in My Requests, then refresh and page through Delivery history. Verify that removing the group grant denies the same link.
