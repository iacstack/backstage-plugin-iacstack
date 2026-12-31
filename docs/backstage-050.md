# Backstage 0.5.0 development guide

[Português (BR)](pt-BR.md) · [Changes since 0.4 and validation limits](release-0.5.0.md) · [Request journal](requests.md) · [Provider matrix](scm.md) · [Controller versions](controller-profiles.md)

This branch is under development. Keep writes and maintenance disabled until the host, authorization policy and recovery procedure have been checked. The [0.4.0 download instructions](install.md) apply to the published version only.

## Try the portal locally

Use Node 24.15 or newer in the 24 line, npm and an installed Chromium. From the repository root, run these commands in an isolated checkout. Adjust the browser path for your system.

```sh
npm ci --ignore-scripts
npm run build
CHROME=/usr/bin/chromium node lab/requests-browser.mjs
CHROME=/usr/bin/chromium node lab/composition.mjs
UX_LAB=1 CAPTURE=/tmp/iacstack-ux CHROME=/usr/bin/chromium node --import tsx demo/server.ts
```

The first two browser checks use the compiled plugin with local fixtures. The final command loads the frontend package in a Backstage app at `/iacstack` using a temporary loopback port and local responses. It exits after capturing screenshots. The lab has no real sign-in, Git publication, cluster admission or execution. Keep test-only auth and responses out of the host.

## Request and track

1. Open **IaC Stack**. With a tracked grant you can start in **My Requests**. Open **Infrastructure Catalog**, select the offering or Golden Path and check the version, owner and destination. Fill in the form.
2. Select **Preview files**. Compare every generated name, path and YAML with the intended change. For Git, choose **Submit for review**. Check the destination and owner in the dialog and select **Confirm submission** once. Cancel and preview again to correct a value. An approved **Create intent** destination is a separate, exclusive lab path where reconciliation can start immediately.
3. Keep the request ID and open **My Requests**. Start with personal history or choose a group you can read. Open the request for its receipt, delivery history and each resource. **Refresh** updates the view without another submission. The active view normally polls every 12 seconds, backs off on errors and pauses when hidden or terminal. Observations become stale after five minutes.

| What you see | What to do |
| --- | --- |
| Registered, queued or a delayed response | Look up the existing ID. If uncertain, have the platform team inspect its task and queue. Never resend to recover a link. |
| **PR created** or **MR created** | Read the source and timestamp. **Verified by the repository integration** records independent verification. **Reported by the authorized workflow** records its explicit declaration. Use **View PR** or **View MR** when present. A missing or unsafe link leaves the receipt intact. |
| **Task completed** without creation confirmation, failure or unknown effect | Ask the platform team to reconcile the original task with the destination. A log, URL or successful task alone is insufficient. Only a confirmed refusal *before dispatch* allows a new preview. |
| Missing review, merge or sync | Follow the organization's review and delivery process. The portal can lack those signals. Independently correlated Controller status may still appear. Check every resource and the time of its last observation. |
| Pending plan | Ask an independent reviewer to open **Change Review**, verify the current attempt, plan, evidence and expiry and decide per resource. Git approval cannot authorize a plan. |

The task link is separate from the review link. For a host workflow, the initiator must still be able to read the matching task at that moment. Other authorized readers can see a stored receipt without access to the task.

## Platform checklist

1. Check [host compatibility](#host-navigation-and-compatibility) first. Use a matching app and backend, register the plugin and Scaffolder module once, protect Auth, Catalog, Scaffolder and Permission, and set up a [persistent journal](requests.md#host-migration). Keep submissions and maintenance disabled during setup.
2. Pin a reviewed [catalog source](central-catalog.md) and module versions. Grant a tracked consumer only the allowed versions and destinations, `iacstack.consume` and `iacstack.requests.readOwn`. Group history needs its own permission, Group UID and current membership. Keep credentials in the backend.
3. Choose **one Git mode per destination** in the [three-destination example](scaffolder-flows.md#configure-the-catalog). Use the [optional GitHub or GitLab modules](scm.md#migrating-a-host-to-050) for repository verification, or [bind an authorized template](scaffolder-flows.md#binding-an-existing-workflow) for a workflow receipt. A failed route never switches to the other. Keep historical readers and delivery identities intact.
4. Check the expected files, authorization and recovery with a separate reviewer in an approved isolated environment. For live status, map the request to each admitted object and grant scoped reads according to [the observation contract](scaffolder-flows.md#independent-observations). A catalog grant alone cannot read Kubernetes.

## Host upgrade rehearsal

For **0.4 → 0.5**, start with the [backup, shutdown and recovery procedure](requests.md#host-migration). Drain and stop every old process capable of writing before the first new backend opens the journal. Disabling migrations still allows older processes to open the upgraded database.

Use only a matched pair from a separately authorized build. Verify its checksums and the host peer graph **before** installation. Run the commands from the Backstage root with the verified files in `/tmp/plugins`. Yarn requires each local archive to be identified by its package name. Do not fetch a 0.5.0 release from these instructions.

```sh
(cd /tmp/plugins && sha256sum -c SHA256SUMS)
yarn --cwd packages/app add @iacstack/backstage-plugin-iacstack@file:/tmp/plugins/iacstack-backstage-plugin-iacstack-0.5.0.tgz
yarn --cwd packages/backend add @iacstack/backstage-plugin-iacstack-backend@file:/tmp/plugins/iacstack-backstage-plugin-iacstack-backend-0.5.0.tgz
```

- Install [only the peers required by the chosen Git binding](scm.md). Register the frontend, backend and Scaffolder module once each as in [installation](install.md). For a `registered` v1 binding use the factories in [the registration guide](scm.md#registering-an-organization-action) instead of the default backend registrations.
- With old writers fenced off, verify migrations 001 through 003 and the retention settings. Check every group UID and current membership against [the individual user grant](architecture.md). Rehearse role separation with two users, a revoked group and a user with overlapping memberships.
- Use the protected [golden template](../examples/golden.yaml) for recipes, the pinned host template for an authorized workflow and the [intent template](../examples/intent.yaml) only for approved exclusive evaluation. Verify broker read access, Scaffolder delegation and plan review with separate identities. Keep remote integration and Kubernetes credentials out of the browser.
- Check [the exact Controller build and engine](controller-profiles.md) per destination. Legacy Golden Paths on 0.8.5 and 0.8.7 render ordinary stacks. Only a [separate, time-limited loopback lab](controller-profiles.md#isolated-linux-lab) can use Controller 81e31b0 for the catalog, Composition and impact V2. The [I6 profile](lab.md#controller-i6-preparation) requires disabled execution history. Delivery receipts stay in the Request Journal. Leave this capability disabled in normal installations.
- In Studio, inspect producer output and consumer input types and establish a direct dependency. Keep the published version immutable. Create and compare a new native version, simulate the squad inputs and submit it for independent review. Never rewrite existing consumers.
- Reconcile pending requests before reopening. If checks fail, [keep writes closed and recover safely](requests.md#rollback-limits).

## Host navigation and compatibility

Register the default frontend export once. Keep the Catalog plugin and the existing Infrastructure tab. Backstage owns the page, history and application prefix. For example, a host under `/developer` can expose the page under `/developer/iacstack`. Copy the link rendered by the app. The plugin uses its root route, the existing `area`, `request` and `proposal` parameters, and the [public route bindings](design/rfc-frontend-host.md). No router, global theme change or new SCM provider is required from the plugin.

| External route | Default host target | Parameters |
| --- | --- | --- |
| `iacstack.ongoingTask` | `scaffolder.ongoingTask` | `taskId` |
| `iacstack.selectedTemplate` | `scaffolder.selectedTemplate` | `namespace`, `templateName` |

Keep the defaults or use the host's normal `app.routes.bindings` for equivalent destinations. A missing route produces an explanation. Keep the receipt and check the binding before retrying navigation. Never resubmit a request to repair a link. After the local build, run `CHROME=/usr/bin/chromium node lab/navigation-browser.mjs` to exercise a prefixed app with simulated routes, browser history, missing bindings and a standalone proposal. This test uses the development lock.

| Evaluated host | Result for 0.5.0 development |
| --- | --- |
| Backstage 1.57.0 | Below the frontend and Catalog API minimums. Router 7.18.8 conflicts with frontend-defaults 0.5.8. |
| Backstage 1.58.0 | Blocked. React 18.3.1 and Router DOM 7.18.8 fail strict installation with frontend-defaults 0.5.9 even before adding the plugin. |
| Other releases | Unverified. No production frontend profile is qualified yet. |

Start with a clean official app outside the checkout. Preserve its manifest and lock. Repeat with the same pair of verified archives installed by file path. Use the host's package manager and a separate strict npm consumer with peer enforcement enabled. Compare all resolved copies, peer warnings, licenses, production and complete audits, including build tools. Run the app's build and consumer type checks without skipping library declarations. Start both services, check one registration per feature, test the Catalog tab, permissions, language, appearance, task links and navigation after refresh and upgrade.

The package has no direct Router, Material UI or core-plugin-api dependency. It still reaches version-bridge through frontend-plugin-api and reaches core-plugin-api and Material UI 4 through Catalog React. Check the host and plugin paths separately. Recheck an official compatible update of the parent packages before installing. Do not bypass peers, suppress findings or reuse the 0.4.0 exception.

## Dependency and acceptance limits

The development lock resolves React Router DOM 7.18.8. Both Backstage frontend-defaults 0.5.9 and core-plugin-api 1.13.1 declare a React Router DOM peer of ^6.30.2. The repository's existing legacy-peer-deps setting is limited to its development fixture. It does not establish a supported host. [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) requires a patched router. Hold rollout until the installation resolves supported, patched peers and passes host navigation tests. No previous waiver applies. The 0.5.10-next.1 and 1.13.2-next.0 peers still require ^6.30.2. Release 6.30.6 is within the advisory range. The relevant fix starts at 7.18.3. Keep the release blocked pending a patched, peer-compatible graph.

On 2026-12-30 UTC the development lock had nine production audit findings (one low and eight moderate) and 29 in the full tree (two low and 27 moderate). Production advisories include [PrismJS](https://github.com/advisories/GHSA-x7hr-w5r2-h6wg), [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq) and [tar](https://github.com/advisories/GHSA-h4px-73qx-fmc4) with [a second tar advisory](https://github.com/advisories/GHSA-q375-c72j-q2hj). The full tree also reports esbuild, glob and minimatch. Review the resolved host and transitive versions separately. Re-run both audits and peer validation after any change. A clean high-severity threshold alone cannot qualify the installation.
