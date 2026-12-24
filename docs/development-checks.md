# Development checks for PR 5

The tested plugin tree is [6b7acdb](https://github.com/iacstack/backstage-plugin-iacstack/tree/6b7acdbd5a8421a693327d2f3a0fe82c2f79f9d6). [12de6e9](https://github.com/iacstack/backstage-plugin-iacstack/commit/12de6e997ae3992dbeefb5ca0c5e0acb6d3b2fc1) contains the Kind-facing changes. [2d35871](https://github.com/iacstack/backstage-plugin-iacstack/commit/2d35871453b1d851a3f1f6971b02db4ebc08b719) adds SCM readback. The diff from [26ae85b](https://github.com/iacstack/backstage-plugin-iacstack/commit/26ae85b296e795794de1622a1749886a7e1b7d0b) preserves the [display contracts](ux-verification.md). These are development results.

## Version boundaries

| Component | Exercised configuration | Boundary |
| --- | --- | --- |
| Controller release | v0.5.0, [441065d](https://github.com/iacstack/iac-stack-controller/tree/441065d5efef9e6b9236f6c97954dec6258b4d0a), east and west first | Run, reconcile and managed review. Retry unavailable with `NoRetryInV050`. |
| Development controller | [39539fc45fab413bbf6b64b2ef5909c80e5d18f1](https://github.com/iacstack/iac-stack-controller/tree/39539fc45fab413bbf6b64b2ef5909c80e5d18f1), matching CRDs and CLI, west only. Local image `sha256:d93264fbdd464887ef8e133157c66f85dd23363f229045fbf320e3dba3efa12e` | Only retry mutation enabled under the pinned development profile. No assumption of availability on newer revisions. |
| New Backstage frontend | Node 24.24.0, React 18.3.1, React Router 6.30.6, frontend-defaults 0.5.9, frontend-plugin-api 1.1.0, Catalog 2.2.0 and catalog-react 4.1.0 | Edge loaded the page and Catalog entity extension. Alpha Catalog API needs version checks. |
| New Backstage backend | backend-app-api 1.9.1, backend-plugin-api 1.12.1, backend-test-utils 1.13.0, scaffolder-node 2.0.0, integration 2.4.0 | Specialized backend with test auth, permissions and auditor. Scaffolder extension point registered both trusted actions. |
| Distribution | Frontend and backend 0.1.0-dev.0 tarballs, [installation](install.md) | Local npm install in a separate empty project using the repository peer policy, scripts disabled. All 12 frontend and 24 backend distribution files matched the build. No publication. |

## Measured scope

Counts are scenarios per row. The focused runs are subsets of the Node total. The other rows group related assertions from the same session. Four external checks remain deferred separately.

| Check | Pass | Fail | Skip | Evidence |
| --- | ---: | ---: | ---: | --- |
| Node tests | 82 | 0 | 0 | `npm test`, including 51 [provider, path and permission cases](../tests/scm.test.ts) and [evidence binding](../tests/review.test.ts). |
| Lint, build, workspace pack | 3 | 0 | 0 | ESLint and Prettier, both TypeScript packages and local archives. |
| [v0.5.0 operations](../lab/verify.ts) | 2 | 0 | 0 | OnDemand Succeeded / Verified with 9 steps and observed claim. Concurrent slot updates returned 200 and 409. Reconcile reached Ready / NoChanges. Denied reviewer run, forbidden inputs, stale and cross-team requests. |
| [Identity and resilience](../lab/resilience.ts) | 5 | 0 | 0 | Swapped subject and SSAR separation, bound-token revocation, failed west connection and recovery, 3 rounds of 6 concurrent reads, TLS rejection and recovery. |
| [Retry](../lab/retry.ts) | 1 | 0 | 0 | Two concurrent 200s mapped to one immutable request. Sequence 2, attempt 1, Succeeded / NoChanges. Denied unauthorized, stale, cross-scope, injected and unconfirmed requests. Operator could create retry, beta could not. No operator create or patch on stacks or Workflows. |
| [Review-only workflow](../lab/review.yaml) | 2 | 0 | 0 | Synthetic Reject and Approve both Delivered. Both reached ExecutionBlocked with no claim or apply stage. Requester, incorrect plan ID, receipt and missing approval field refused. Technical automation only. |
| [Evidence browser](../lab/evidence-browser.ts) | 3 | 0 | 0 | Escaping and 160-line notice, filtered or oversized content and timeout, close and reopen with no previous payload and stream cancellation. |
| [Presentation browser](../lab/ux-browser.ts) | 4 | 0 | 0 | English timestamps and drift filters, preview invalidation and digest, mark and responsive DAG, design and submission labels. |
| Clean host | 4 | 0 | 0 | Trusted action registration, backend 403 for unmapped user and unavailable scope for missing token, fleet and Catalog routes. |

The [earlier matrix](scm-verification.md) covers 100-stack CLI parity, retained history, topology, Golden Path sync through local Argo CD and the prior diff. Those results remain tied to the revisions in that report. This pass exercised the changed publication boundary with simulated GitHub, GitHub Enterprise and GitLab transports using the actual installed Scaffolder handlers. It checked a blueprint followed by four manifests, host, path and scope injection, malformed names, alternate files, racing refs, moving base, 401, 403, 429 on preflight, unexpected refs, extra paths, changed bytes, malformed review URLs and a lost response after review creation. The repeated proposal stopped on the existing branch. See [merge-time controls](scm.md). No external SCM write was used for these tests.

### Identity and audit trace

Kubernetes SelfSubjectReview and SelfSubjectAccessReview used individual short-lived ServiceAccount tokens. The Backstage identities and audit sink were local test services. Deleting the bound Secret invalidated a previously working token. A live operator token still worked. The [assertions](../lab/assert-audit.ts) checked actor, verified subject, target UID, command and request correlation and excluded raw inputs, review fields and credentials.

| Action and lab principal | X-Request-Id | Kubernetes record UID |
| --- | --- | --- |
| Run · alpha | `16fe2904-218c-477a-9197-49bc2b897631` | `774d08a2-1190-4813-aeb2-c6e566e0eb9c` |
| Reconcile · operator | `42c4a23f-0d9a-49bf-b602-4d336b58fdc8` | `8cd7c97a-f17e-49b6-8187-5c6a9e6a99db` |
| Retry · operator | `376d6697-4631-44b1-992d-4f0db8f53d39` and `fb972867-1564-4734-8a8f-eccd7b5f4621` | `c5f78ab7-d685-4fdd-98aa-403a0344f868` |
| Reject · reviewer | `6c8bfb48-4b11-48e0-bc3e-3d7afb3a2575` | `321ba7de-baf1-4ac3-9b05-4f85eb1ba128` |
| Approve · reviewer | `c391efbb-672e-4bfd-b7c2-faa58d0b9a83` | `9833cf6f-c1d1-408b-8a46-d59dadf94db2` |

The loopback relay passed TLS through to west. The first reset left a pooled connection alive. After closing existing sockets too, west was unavailable with no rows property while east retained its rows. A stalled handshake returned in 5,507 ms, then both recovered. A wrong Kind CA failed. A local TLS pair separately accepted the valid endpoint and rejected an expired leaf signed by the same local CA. These checks simulate transport failures without stopping the Kubernetes control plane. The two named clusters and task images were removed after preserving results.

The evidence browser used a separate HTTPS fixture and synthetic token, real backend and compiled page. The observed response codes were 200, 422, 422, 403, 413 and 503. A 272 KiB stream was refused, and a slow stream closed on cancellation. No synthetic token or evidence marker appeared in the checked browser DOM, console, broker JSON, audit collector or captured process output. An initial harness wait on a discarded HTTP error body stalled. The test now checks the sanitized broker JSON and the visible error. This does not cover unmarked secrets, every host logger or external proxies. Require sanitized runner outputs. Guest refresh 404 is expected in this isolated test app.

## Browser captures

[Fleet](media/identity/fleet.png) · [Dark content](media/identity/fleet-dark.png) · [Builder and dependencies](media/identity/builder.png) · [Squad form](media/identity/catalog.png) · [Blueprint review](media/identity/design.png) · [Manifest preview](media/identity/preview.png) · [Simulated task receipt](media/identity/result.png)

Edge captured the actual compiled page with sample data, a simulated task response and a pt-BR browser. The test toggled the Backstage theme attribute on a local wrapper and checked width at 390 px. The [official mark](https://github.com/iacstack/iac-stack-controller/blob/3787f54a57fdf9acd8ccf779e90e4f6153efa0ed/website/static/brand/mark.svg) is packaged locally, Git blob `d72890d8e06d2046d26772bd6faf16f65e071b47`. No shell or navigation customization is required.

## Joint qualification gates

1. Freeze the controller, CLI, CRDs, runner and both client candidates together. Repeat contract discovery, attempt identity, outcome uncertainty, terminal states, RBAC and affected actions on those exact builds. Require v0.5.0 to keep retry disabled.
2. Exercise a corporate IdP and real permission policy with distinct users, token rotation, the production-style task queue and an auditable sink. Verify a fresh host installation by an independent operator.
3. Verify protected branches, full diffs at merge time, real PR or MR creation and independent owner review per enabled provider in an approved sandbox.
4. Observe a human using the plan, deciding and following the resulting workflow. Keep release, npm and directory submission subject to separate authorization.
