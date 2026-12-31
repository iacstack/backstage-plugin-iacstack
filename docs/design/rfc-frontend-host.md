# RFC — Backstage frontend integration and routing

**Accepted** · 2026-12-30 UTC · [ADR 0028](../adr/0028-host-navigation.md) · [Starting point](https://github.com/iacstack/backstage-plugin-iacstack/blob/2eaf6924ee7b3c99efdee5b88051505cd233a3b9/plugins/frontend/src/index.tsx)

## Contract

Use the new frontend system with the default `iacstack` plugin export, the existing `Infrastructure` and `EntityInfrastructure` exports, `PageBlueprint` and the Infrastructure Catalog tab. Retain their IDs, labels, filters, paths and the root route ref. Retain existing host discovery, authentication, fetch, storage, theme, language, configuration, template names, task schema and Scaffolder action IDs. Preserve the two existing tarballs. Leave provider registration and credentials with the host.

## One source of navigation state

At the Backstage boundary read `useAppLocation()` and use `useAppNavigate()` for imperative changes. Views consume a location snapshot and request an area, request, proposal or home transition. Build a new query from the current location for each transition. Commit one navigation per user action. Derive selection from the new location, including after back, forward, refresh and a change made by the host. Cancel stale loads and reset only the affected cursor. A render or history event must never repeat a submission. Keep the existing area and entity boundary for draft state.

| Intent | Host behavior |
| --- | --- |
| Area or home | Preserve unrelated query keys and the fragment. Match existing area selection and invalid-area recovery. Clear a stale request on an area change. Never infer extra permissions. |
| Request receipt, list or detail | Set `area=myRequests`. Encode the existing opaque request ID once. Drop incompatible `proposal` and remove `request` on list return. Keep real hrefs for open-in-new-tab and copy. |
| Standalone proposal | Preserve the legacy `?proposal=…` deep link with the existing valid single identifier and absent explicit area. Preserve in-area tracking when the area is explicit. A standalone link must not trigger a fleet read. |
| Entity | Keep the entity reference and allowed kinds. Do not let query parameters override entity scope. Resolve any exit to the plugin page using its root route ref. |
| Template or task | Use external route refs and resolve them through the host. Preserve the existing namespace, template name and opaque task ID. No hard-coded origin, installation prefix or provider. |

Use the unstyled public `RouterLink` for host links that must keep current markup and scoped classes. Use `useAppHref` only when a browser-ready string is required, for example a copy action. Do not feed that prefixed URL back into the app router. Use `useRouteRef` for host paths and `createExternalRouteRef` with verified default targets. The 1.58.0 Scaffolder package exposes `scaffolder.selectedTemplate` with `namespace` and `templateName`, and `scaffolder.ongoingTask` with `taskId`. Verify the actual bindings and escaping in each target release. Handle a pending or absent route explicitly. Keep the receipt and display the localized reason and recovery path if navigation is unavailable. Never guess a fallback path. Validate existing routes when discovery is on and when registration is manual, separately.

Preserve the fragment explicitly. The search setter in frontend-plugin-api 1.1.0 clears it. Do not use a second browser router, `window.history`, an independent popstate listener or a global redirect. Isolate the test navigation driver from shipped code. Keep existing validated external links to Git, execution and evidence separate from internal navigation. Preserve native modified clicks and safe new-tab behavior. Do not turn a query value into an arbitrary destination.

## Dependency policy

Keep React and React DOM as matching host peers. Use the public frontend plugin API and the existing Catalog adapter as declared runtime dependencies. Avoid private imports. The existing `plugin-catalog-react/alpha` entry point is the published home of `EntityContentBlueprint` for this baseline. Confine it and `useEntity` to a single integration module and test discovery and rendering. Switch only to an equivalent supported public export with the same contract. A lazy chunk does not remove an install-time peer.

Check emitted declarations in a consumer without workspace hoisting. Account for `@backstage/filter-predicates` if directly referenced by the public types. Remove the unused direct `@backstage/core-plugin-api` declaration only after proving the emitted package, public declarations and CLI checks remain correct. Never publish fabricated peer ranges or silently narrow the React contract. Keep host assembly packages in test consumers. Do not ship a router, adapter, Material UI runtime, provider implementation or host lock in the plugin.

## Failure and migration

New installs and upgrades must pass the same empty-host and installed-host checks with the same resolved framework versions. Compare duplicate modules, licenses, alerts, build output, registration, navigation, appearance and authorization. An incompatible host remains outside the supported matrix. Keep the last approved host pair available, reconcile outstanding requests before rollback, and never resubmit a task during navigation or recovery. No API, database, template, identity or controller migration is proposed.

## Offline experiment with required API peers

The [comparison tool](../../lab/host-api-peers.mjs) is confined to the lab. The accepted dependency contract and shipped manifests remain unchanged. Run it with the 0.5.0 frontend, the generated Backstage 1.58.0 app manifest and a **new** directory outside both projects.

```sh
node lab/host-api-peers.mjs plugins/frontend/package.json "$APP/package.json" "$NEW_DIR"
node --test --test-isolation=none lab/host-api-peers.test.mjs
```

The two detached files model a plugin that requires the app to supply Frontend Plugin API and Catalog React with their existing ranges. The app already supplies the former. It must declare the latter directly. With no Catalog provider Yarn must report an unsatisfied peer. With both providers compare each virtual locator with the app's, preserve all warnings, and compare the whole lock outside the app and frontend entries. Neither file declares a Router requirement for the plugin. Do not install or publish the comparison files.

A matching set of peer failures against the empty host only measures the plugin's contribution. The 1.58.0 baseline still selects Router 6.30.6, affected by [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87). Its v6 adapter and Catalog React ranges exclude the patched v7 line. Keep support blocked until the upstream graph, security checks and consumer tests meet the criteria above. Adopting a new consumer requirement needs a separate contract decision.
