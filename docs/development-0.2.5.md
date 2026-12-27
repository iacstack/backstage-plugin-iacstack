# Backstage v0.2.5 development checks

Local development on 2026-12-25, implementation `1ce6beb8215bb0339568defb31f7981738cf2093` based on `04af39fd0d652c96d458d1e1202200d066e7b179`. See the [area and registration guide](areas.md). Release qualification and promotion remain pending.

## Observed results

| Surface | Result and limits |
| --- | --- |
| Fast checks | 112 Node tests passed, 0 failed, 0 skipped. Six offline release guards passed. ESLint, Prettier, build, static probe type check and strict checking of new tests passed. Local archives verified with 17 frontend and 33 backend members. |
| Dependencies | Production audit reported eight moderate findings through PrismJS and uuid, no high or critical findings. Review upstream Backstage compatibility before changing transitive versions. |
| Backstage | Local Node 24 host with both development archives, new frontend and native sidebar in Edge. Four independent lab sessions. The lab supplies Catalog responses, identities and Backstage permission decisions. Kubernetes checks use separate mapped service accounts. Corporate login and a production permission policy remain unverified. |
| Authorization | Operator saw Operations only. Designer, requester and reviewer each saw Operations plus their respective area. Each session rejected unauthorized direct links and API requests. Repeated area parameters returned 400. Operator and reviewer could not search the registry. Only the designer could read bindings. |
| Catalog | 324 initial definitions, 325 after the offering and 326 after the path. Search, page changes, multi-selection, simulation, individual preview and composed proposal passed. The keyboard fixture separately returned 12 lightweight results per full page and excluded its restricted item. |
| Compatibility | Reopened Linux Web Server v1, simulated three manifests, compared a new v2 draft with v1 and checked the squad form. No submission in that regression. The legacy browser fixture passed the 390 px, dark mode, drift, locale, DAG, preview invalidation and simulated acknowledgement checks. |

## Git and Scaffolder

The browser posted through the Scaffolder task endpoint in a loopback host. The lab invoked the registered `iacstack:golden` action with simulated task context and provider transport. The Git repository was local with no remotes. The harness verified the base, deterministic branch, exact paths and preview bytes before committing. A separate lab step simulated Git review, advanced the local base for the first two definitions and updated the approved registry. No Git service, human review, real task worker, remote merge or GitOps sync is claimed.

| Local commit | Observation |
| --- | --- |
| `ad783202c8dcd8bd8a18e7f1b4cbda2d90d0dfed` | New offering `event-stream@v1`, OpenTofu binding and bounded integer input, from Studio. |
| `137df4a8aff4e2f48fa1e08e5b712f0f99f5e56f` | `event-pipeline@v1` composed the pinned stream and NGINX. Simulation produced two files and zero tasks. |
| `da0bb67f62293cb3e2c49bde1e1d77ad6c7c7f71` | Squad previewed the individual offering with eight partitions. The separate composite proposal produced two `payment-feed` manifests with six partitions, fixed port 8080, service binding and an explicit dependency. The branch stayed unmerged. |

## Managed change review

A separate Kind fixture ran four real offline Terraform plans via Argo Workflows and the [official controller and runner](release-0.2.0.md#official-artifacts). The workflow planned a local `terraform_data` resource and had no apply stage. Two names matched the reviewer's grants. The browser excluded the other two from the queue, filtered by name, opened the authorized report, checked digest verification and confirmed the exact Plan ID. Approval remained disabled until the required change ticket was present.

The automated lab reviewer selected **Reject** for `payment-network`. Exactly one IaCStackApproval matched the broker's audit UID. Kubernetes reported `Delivered` and `ReconcileBlocked`. Only `payment-edge` remained visible to that reviewer. This proves the rejection path under lab authorization. It does not establish human acceptance or an approved apply. The browser checked the final count and visibility after a count-label fix and a stricter artifact configuration check, without replaying the decision. The dedicated cluster and ephemeral credentials were removed.

## Browser evidence

These are real lab captures from different stages. Operations predates the decision. The queue capture follows it. Editor and simulation screens were also reopened after registration for layout checks. The fictional SCM host in the screenshots represents local transport.

| Area | Captures |
| --- | --- |
| Operations | [Fleet](media/v025/01-Operations.png) · [History](media/v025/01-History.png) |
| Golden Path Studio | [Studio](media/v025/02-Studio.png) · [New offering](media/v025/03-Register-offering.png) · [Select](media/v025/04-Select.png) · [Builder](media/v025/05-Builder.png) · [Simulation](media/v025/06-Simulation.png) |
| Infrastructure Catalog | [Search](media/v025/07-Infrastructure-Catalog.png) · [YAML review](media/v025/08-Manifests.png) |
| Change Review | [Queue after rejection](media/v025/09-Change-Review.png) · [Plan before decision](media/v025/10-Review-plan.png) |

For regression testing use [the loopback persona checks](../lab/catalog-browser.ts), [authorization contracts](../tests/areas.test.ts) and [catalog lifecycle tests](../tests/catalog.test.ts). A staged main artifact, extended qualification, independent acceptance and publication authorization are outside this development run. No cloud tests, controller v0.7 validation or dynamic output bindings were included.
