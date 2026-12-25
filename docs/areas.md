# One Backstage plugin, four areas

The table describes the scope-based configuration from the unpublished v0.2.5 development checkpoint. In v0.2.6 use [central catalogs](central-catalog.md) for independent Studio and Infrastructure Catalog access. A central grant requires no fleet permission, deployment scope or Kubernetes credential. Existing Operations, entity and Change Review access stays separate.

| Area under `/iacstack` | Backstage permissions and matching grant actions in the same scope | What opens |
| --- | --- | --- |
| Operations · `?area=operations` (default) | `fleet` | Authorized inventory. Grant `detail`, `history`, `topology`, `execution`, `logs`, `requests` and other reads separately. |
| Golden Path Studio · `?area=studio` | `fleet`, `design` and a configured design destination | Offerings, versioned paths, simulation and Git proposals. |
| Infrastructure Catalog · `?area=catalog` | `fleet`, `consume` with a catalog or `fleet`, `template` for configured legacy templates | Search, request, preview, submit and follow the Scaffolder task link. |
| Change Review · `?area=review` | `fleet`, `detail`, `execution`, `artifact`, `review`, `decide`, configured Argo evidence, allowed artifact and runner-bound target | Pending changes ordered by deadline. |

Use the existing `iacstack.<action>` permissions and [scope configuration](install.md#authorization). The broker intersects decisions with grants for the authenticated principal. It rejects designer/requester overlap and reviewer overlap with design, requests or operational mutations across the configuration. Keep identities canonical. Explicitly grant any `reconcile`, `run` or `retry` action separately. My Squad, labels and entity relationships only narrow the view. The entity Infrastructure tab stays in Operations.

`GET /v1/fleet?area=...` returns the granted area keys and only the selected area's scopes. Unknown or duplicate values fail validation. A known area without a grant returns 403. The menu reflects configured permissions. Runtime, mapped identity, RBAC, allowed destinations and evidence are checked independently. A granted area can show an unavailable scope. A partial queue is never a global count. Old backends without area metadata expose only Operations to this client.

## Review a change

Use All authorized or My Squad, cluster and namespace filters, then open the pending stack. The queue excludes off-target, stale, suspended, deleting, destroy, expired and closed records. A row is a snapshot. Review the current Governance panel and open the authorized plan. Check its digest when required, exact plan ID, workflow and any structured policy evidence. Unknown policy data carries no recommendation. Supply the required fields such as CHG and confirm the decision. The broker rechecks live state before creating a bound approval. A stale record may disappear on refresh. Check Requests with a separate read grant or inspect Operations for the result. There is no bulk approval.

## Register a new product without changing plugin code

1. The platform reviews a module repository, directory, full commit, workflow alias and optional engine identifier. Add the exact tuple to the destination's trusted `catalog.registry.bindings`. Verify that the workflow actually implements this engine and schema. The engine is a short identifier, never an executable or command. Keep old tuples for existing pins. Adding an engine to a published definition requires a new version. See [registration and hashing](catalog.md#register-a-destination).
2. In Studio choose **New offering**, enter a stable ID such as `event-stream`, metadata and version, and select that binding. Above eight bindings the editor offers search across repository, path, SHA, release, engine and workflow. Add a required integer `partitions` with minimum 1, maximum 64 and default 3. The designer defines a bounded JSON Schema. Neither Terraform nor Ansible code is inspected.
3. Simulate, then preview the definition and submit for Git review. The trusted action proposes `offerings/event-stream/v1.yaml`. An independent reviewer checks the Git diff and the alias binding. After merge, register the actual merged commit and file SHA-256 in the trusted overlay and reload it. Include the new pin in any restricted `catalogVersions`. A Scaffolder receipt alone gives no visibility.
4. In **New Golden Path** search and select the stream and NGINX. Expose partitions, fix the port, bind server name to service and make NGINX depend on the stream. Use shared inputs for values entered once across compatible fields. Check **Preview as squad**, then repeat independent Git review and registration for `blueprints/event-pipeline/v1.yaml` with exact child references in `requires`. **New version** preserves the previous bytes.
5. In Infrastructure Catalog select the individual or composite version. Review every YAML and submit. Track the generated task and Git proposal using the returned link. After independent merge and GitOps synchronization, use Operations and the stack's Requests tab where granted. The portal does not merge, apply or infer a sync from a task. A reusable definition and a live IaCStack have separate lifecycles.

The generic editor and renderer already existed in v0.2.0. Their source is the explicit [registry](catalog.md). Legacy template shortcuts and the old four-type builder remain available only through their existing mappings. They do not populate the extensible registry. Dynamic cross-stack outputs remain deferred.
