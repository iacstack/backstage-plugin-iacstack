# Backstage 0.5.0 development guide

[Português (BR)](pt-BR.md) · [Request journal](requests.md) · [Provider matrix](scm.md) · [Controller versions](controller-profiles.md)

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

1. A consumer with a tracked grant lands in **My Requests**. Open **Infrastructure Catalog** and select one catalog, owner and destination. Review the version and parameters. Check all proposed files and the delivery mode. Direct creation may start reconciliation immediately.
2. Confirm once. Registration is the first durable fact. If the response is delayed, keep the link and refresh the request. Ask the platform team to inspect the task before any new submission. A group reader may see the order without seeing the initiator's task.
3. For Git, follow the review, merge and independent sync. For direct delivery, look for each admission receipt. Wait for Controller evidence for each child. Use **Refresh** for one child or the request. A visible active view polls every 12 seconds under normal conditions. It backs off on errors and pauses when hidden or terminal. At five minutes an observation is stale.
4. For a pending plan ask an independent reviewer to open **Change Review**. Filter by available verified attributes. Select the exact plan, check expiry, evidence and required fields and decide separately for each resource. A recorded decision may still await delivery. Never infer a successful operation from an accepted decision or from another child's result.

## Host upgrade rehearsal

Use only a matched pair from a separately authorized build. Verify its checksums and the host peer graph **before** installation. Run the commands from the Backstage root with the verified files in `/tmp/plugins`. Yarn requires each local archive to be identified by its package name. Do not fetch a 0.5.0 release from these instructions.

```sh
(cd /tmp/plugins && sha256sum -c SHA256SUMS)
yarn --cwd packages/app add @iacstack/backstage-plugin-iacstack@file:/tmp/plugins/iacstack-backstage-plugin-iacstack-0.5.0.tgz
yarn --cwd packages/backend add @iacstack/backstage-plugin-iacstack-backend@file:/tmp/plugins/iacstack-backstage-plugin-iacstack-backend-0.5.0.tgz
```

- Install [only the peers required by the chosen Git binding](scm.md). Register the frontend, backend and Scaffolder module once each as in [installation](install.md). For a custom binding use the factories in [the registration guide](scm.md#registering-an-organization-action) instead of the default backend registrations.
- Freeze writes and drain the old queue. Back up the database and test restore. Follow the [002 migration and retention settings](requests.md#host-migration). Check every group UID and current membership against [the individual user grant](architecture.md). Rehearse role separation with two users, a revoked group and a user with overlapping memberships.
- Install only reviewed [golden](../examples/golden.yaml) and, for approved exclusive evaluation, [intent](../examples/intent.yaml) templates. Verify broker read access, Scaffolder delegation and plan review with separate identities. Keep remote integration and Kubernetes credentials out of the browser.
- Check [the exact Controller build and engine](controller-profiles.md) per destination. Legacy Golden Paths on 0.8.5 and 0.8.7 render ordinary stacks. Only a [separate, time-limited loopback lab](controller-profiles.md#isolated-linux-lab) can use Controller 81e31b0 for the catalog, Composition and impact V2. The [I6 profile](lab.md#controller-i6-preparation) requires disabled execution history. Delivery receipts stay in the Request Journal. Leave this capability disabled in normal installations.
- In Studio, inspect producer output and consumer input types and establish a direct dependency. Keep the published version immutable. Create and compare a new native version, simulate the squad inputs and submit it for independent review. Never rewrite existing consumers.
- If rollout fails, stop new submissions, retain the journal and confirm open tasks with the platform team. Restore the matched host pair, module, templates and settings only after reconciling the backup window. Preserve a compatible reader for active requests. Never compensate by deleting resources or resending an order.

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
| Backstage 1.58.0 | Blocked. The generated Yarn app uses React 18.3.1 and Router DOM 6.30.6. It has unmet peers and security advisories before installation. The plugin adds a missing Router DOM provider for its frontend dependencies. Router DOM 7.18.8 conflicts with frontend-defaults 0.5.9. |
| Other releases | Unverified. No production frontend profile is qualified yet. |

Start with a clean official app outside the checkout. Preserve its manifest and lock. Repeat with the same pair of verified archives installed by file path. Use the host's package manager and a separate strict npm consumer with peer enforcement enabled. Compare all resolved copies, peer warnings, licenses, production and complete audits, including build tools. Run the app's build and consumer type checks without skipping library declarations. Start both services, check one registration per feature, test the Catalog tab, permissions, language, appearance, task links and navigation after refresh and upgrade.

The package has no direct Router, Material UI or core-plugin-api dependency. It still reaches version-bridge through frontend-plugin-api and reaches core-plugin-api and Material UI 4 through Catalog React. Check the host and plugin paths separately. Recheck an official compatible update of the parent packages before installing. Do not bypass peers, suppress findings or reuse the 0.4.0 exception.

### Reproduce the host comparison

On 2026-12-31 UTC the 1.58.0 generated host with Yarn 4.13.0 had 27 unmet peer requirements. Installing the development archives from `6c960d8` raised this to 28. Both host builds, strict consumer types, page reload, entity tab and Scaffolder registration worked. The unprivileged guest correctly received a denial. Production and full audits each reported the same 88 advisories before and after installation, including two critical and 46 high. A separate experiment forwarding Router DOM as a required peer removed the extra warning but retained the vulnerable router. The package keeps the [existing contract](adr/0028-host-navigation.md). There is no supported profile in these results.

In the two frozen app roots, record the outputs below. Use absolute paths outside the checkout, first with `prefix=/tmp/H0` and then with `prefix=/tmp/H1`. Preserve both audit exit codes and review the reports even when the command exits nonzero.

```sh
yarn install --immutable
yarn explain peer-requirements > "$prefix.peers"
yarn npm audit -A -R --environment production --json > "$prefix.prod"
yarn npm audit -A -R --json > "$prefix.all"
```

From the plugin checkout run `node lab/host-delta.mjs /tmp/H0 /tmp/H1`. The [offline comparison](../lab/host-delta.mjs) reports additions and removals by peer ID and advisory with affected versions. It fails on missing or malformed evidence, unresolved peers or high and critical advisories on either side. Investigate each new peer with `yarn explain peer-requirements <id>` in its host. A zero delta cannot qualify a host. Keep the separate strict npm and browser checks.

## Dependency and acceptance limits

The development lock resolves React Router DOM 7.18.8. Both Backstage frontend-defaults 0.5.9 and core-plugin-api 1.13.1 declare a React Router DOM peer of ^6.30.2. The repository's existing legacy-peer-deps setting is limited to its development fixture. It does not establish a supported host. [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) requires a patched router. Hold rollout until the installation resolves supported, patched peers and passes host navigation tests. No previous waiver applies. The 0.5.10-next.1 and 1.13.2-next.0 peers still require ^6.30.2. Release 6.30.6 is within the advisory range. The relevant fix starts at 7.18.3. Keep the release blocked pending a patched, peer-compatible graph.

On 2026-12-30 UTC the development lock had nine production audit findings (one low and eight moderate) and 29 in the full tree (two low and 27 moderate). Production advisories include [PrismJS](https://github.com/advisories/GHSA-x7hr-w5r2-h6wg), [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq) and [tar](https://github.com/advisories/GHSA-h4px-73qx-fmc4) with [a second tar advisory](https://github.com/advisories/GHSA-q375-c72j-q2hj). The full tree also reports esbuild, glob and minimatch. Review the resolved host and transitive versions separately. Re-run both audits and peer validation after any change. A clean high-severity threshold alone cannot qualify the installation.
