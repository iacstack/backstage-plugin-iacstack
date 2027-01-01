# ADR 0028 — Host navigation and frontend compatibility

**Accepted** · 2026-12-30 UTC · IaC Stack for Backstage · [0.5.0 development baseline](https://github.com/iacstack/backstage-plugin-iacstack/blob/2eaf6924ee7b3c99efdee5b88051505cd233a3b9/plugins/frontend/src/index.tsx) · [Frontend host RFC](../design/rfc-frontend-host.md)

## Context

The host owns routing, discovery, identities and integrations. The page uses Backstage location hooks, while nested views also write browser history and construct Scaffolder URLs. These paths disagree when the app is mounted under a prefix or uses custom route bindings. The entity extension and the application's dependencies can also constrain router and UI peers independently of the plugin.

## Alternatives

Keeping browser history in individual views makes base paths and back navigation depend on the embedding page. Shipping a router or a page adapter adds another version constraint. Removing the entity extension or selling it as a separate package would change the installation and the user journey. Moving every framework dependency to optional peers would hide imports required by the default export. Waiting for upstream alone leaves the two navigation paths in place.

## Decision

Use the new Backstage frontend's public location, navigation, link and route APIs at the plugin boundary. Views receive navigation intentions and host-resolved destinations. Let the host own browser history, base paths and external route bindings. Preserve the native page, entity content, existing public exports and the one-time registration of each feature. Keep external evidence links under the existing trust policy.

Keep React and React DOM shared with the app. Declare every runtime import and emitted type dependency, use only ranges justified by the APIs consumed, and avoid a direct dependency on any host distribution, router, adapter or styling framework. Isolate the existing Catalog integration within the package without dropping its required dependency. A package manager's successful resolution alone cannot establish support.

## Consequences and invariants

The same package must work with ordinary host configuration. Neither an app fork nor a new provider is required. Honor deep links, query state, history, keyboard behavior, translated labels and scoped styles. A missing target must be explained without guessing a URL or widening access. No URL grants authority. No change to permission checks, tasks, API payloads, CORS, controller access or journal semantics.

A supported combination requires a clean host before and after package installation, strict peers, independent dependency audits, successful consumer builds and browser checks. Recheck these conditions on upgrades. Preserve the matched host, lock, packages and configuration for rollback.

## Related decisions

This extends [0001](https://github.com/iacstack/backstage-plugin-iacstack/blob/2eaf6924ee7b3c99efdee5b88051505cd233a3b9/docs/adr/0001-backstage-client-boundary.md), [0018](https://github.com/iacstack/backstage-plugin-iacstack/blob/2eaf6924ee7b3c99efdee5b88051505cd233a3b9/docs/adr/0018-plugin-presentation.md), [0023](https://github.com/iacstack/backstage-plugin-iacstack/blob/2eaf6924ee7b3c99efdee5b88051505cd233a3b9/docs/adr/0023-request-scope.md) and [0025](https://github.com/iacstack/backstage-plugin-iacstack/blob/2eaf6924ee7b3c99efdee5b88051505cd233a3b9/docs/adr/0025-host-publishers.md). It supersedes none. See [Backstage routing](https://backstage.io/docs/frontend-system/architecture/routes/) and [scoped plugin routing](https://github.com/backstage/backstage/issues/33603).
