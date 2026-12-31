# Disposable Kind qualification

## Controller I6 preparation

Use a clean disposable Linux amd64 checkout of Backstage 0.5 with Node 24, npm, Git, jq, GNU coreutils and Helm 3.19.4. No credentials, existing cluster or kubeconfig are needed. Copy the reviewed 40-character plugin SHA from the handoff. The [Controller lock](../conformance/controller/0.9.0/revision.json) identifies the source revision, tree, RFC, manifest and chart metadata. The source chart still declares 0.8.6. Never install that default tag. The render selects a local test image with pull policy Never.

```bash
set -euo pipefail
export REVIEWED_SHA='<reviewed Backstage SHA>'
git switch --detach "$REVIEWED_SHA"
npm ci --ignore-scripts
work=$(mktemp -d)
bash lab/qualify.sh "$work" i6-prepare
sha256sum -c "$work/backstage.sha256"
(cd "$work" && sha256sum -c controller.sha256)
```

The command fetches only the pinned public commit. Set `CONTROLLER_SOURCE` to an existing Git checkout at that commit to use its local objects. It archives that commit, compares every contract file, lints and renders Helm, builds the plugin and checks the compiled preview. The active vector uses the upstream clock of 2026-01-01 00:00 UTC. Synthetic disabled cases use 2026-12-30 16:02 UTC. A live API requires its own current lease. The GitHub and GitLab tests intercept provider requests in memory. The direct API test uses a simulated create-only endpoint. All three require the same single parent. No external review is opened.

### Hosted development smoke and independent retest

Use [Kind qualification](../.github/workflows/kind.yml) only on the reviewed `dev/backstage-v0.5.0` head in the public repository, on standard GitHub-hosted Ubuntu. Keep both release identifiers empty. Check `REVIEWED_SHA` against the PR before each dispatch. Select one case per run. For example, from the reviewed checkout use

```bash
gh workflow run kind.yml --ref dev/backstage-v0.5.0 -f suite=i6-kind \
  -f reviewed_sha="$REVIEWED_SHA" -f driver=argo -f engine=terraform -f scenario=execute
```

| Scenario | Evidence required before accepting the run |
| --- | --- |
| `preview` | Original read-only CLI and compiled backend digest comparison. Stop before creating a parent. |
| `execute` (default) | `SUBMITTED`, `PENDING`, a leader change, `RECOVERED`, `APPROVED`, `VERIFIED` and `READBACK`, in order. |
| `local-git` | Also require `LOCAL_GIT` for one identical parent in a fresh clone over file-only Git. The lab submits the retrieved bytes to the API. This tests neither an SCM provider nor a GitOps reconciler. |
| `profiles` | Separate fresh clusters for v0.8.5 and v0.8.7. Require two `INSTALLED` results, live API and image checks, typed server dry-run, wrong-version refusal and both cleanups. Driver and engine inputs are unused. This does not execute a stack on those releases. |

For I6 choose `argo` or `tekton` and `terraform` or `tofu`. Kind 0.30.0 runs Kubernetes 1.35.0 with the pinned source build and a local catalog. Execution selects its approval-enabled template, so its digest can differ from the original preview. The lab submits the compiled intent under a restricted author identity. A separate automated identity checks the live plan digest and approves that plan through the CLI. After leader replacement the parent, child, workflow UID, attempt and pending decision must match. Require one native apply, a confirmed claim and target ConfigMap, then a Ready parent and child in the compiled reader. The plugin receives no administrator kubeconfig.

Record the plugin and Controller SHAs, inputs, run ID, digests and cleanup. Require a successful job and every owned cluster's cleanup message. No cloud infrastructure, external SCM write, human decision, host login or release upload is exercised. Keep independent qualification and the staged release gate separate. The workflow never asserts `hostVerified`. The [official host Router issue](backstage-050.md) remains open. Preserve strict peer and security checks.

## Historical baseline and extended release lane

Use the exact [v0.6.0 release artifacts](release-0.2.0.md#official-artifacts). The installer checks the configured references and the OCI chart digest before creating a cluster. Use dedicated names, kubeconfigs, an unused local day2 image tag and a private empty directory. The installer limits each node to two CPUs and 3 GiB. The optional CD exercise can require more memory on east.

Use a Linux amd64 host with Docker, Helm 3, kubectl, Kind, Node 24, OpenSSL, curl and a private directory. In WSL with Windows Node, use the same directory with its native path in each shell. Never commit it. All scripts are run from the integration checkout. Use empty, dedicated clusters and never point this setup at a shared namespace. Installation initializes two local ConfigMaps. Run it once.

```bash
set -euo pipefail
export IACSTACK_LAB="$PWD/.lab"
export IACSTACK_LAB_CONTROLLER='ghcr.io/iacstack/iacstack-controller@sha256:d0845b7e6b74953954b714611e6e289a2362ce2a56c3a8525283ac49687cc802'
export IACSTACK_LAB_RUNNER='ghcr.io/iacstack/iacstack-runner-opentofu@sha256:e230d5958bc8e18cb689cb883f163a87f40e5053bfda6dd40e522a98efecf478'
mkdir -m 700 "$IACSTACK_LAB"
npm ci --ignore-scripts
npm run build
bash lab/install.sh "$IACSTACK_LAB"
bash lab/access.sh "$IACSTACK_LAB"
node --import tsx lab/verify.ts
node --import tsx lab/render.ts
bash lab/fleet.sh "$IACSTACK_LAB"
kubectl --kubeconfig "$IACSTACK_LAB/east.yaml" -n day2-operations wait iacstack/atlas-ansible --for=condition=Ready --timeout=180s
bash lab/parity.sh "$IACSTACK_LAB"
node --import tsx lab/measure.ts
npm run demo
```

Open the printed loopback URL. The demo uses the Backstage guest screen and the lab-only guest fallback on a random local origin. The internal test host injects a synthetic operator behind a read-only proxy. Use the real identity provider in your portal. For browser checks with an existing Chromium-compatible executable, run `CHROME=/path/to/chromium CAPTURE="$IACSTACK_LAB/screens" npm run demo`. No screenshot is generated by a drawing library.

The lab extends the pinned OpenTofu runner locally with kubectl for Day 2. It never pushes that image. The real Day-2 workflow changes a disposable enrolled ConfigMap. The fleet fixture uses five offline OpenTofu previews with no cloud providers plus idle and suspended definitions. The preview aliases do not fetch the example source URLs or provision the resources named in the blueprint. Verify filter counts before adding any other examples. The CD workflow below reads separate, pinned Git snapshots.

For the reusable extended CI entry point, dispatch the Kind workflow once for the staged candidate (see [qualification runbook](qualification-runbook.md)), or use `CHROME=/path/to/chromium bash lab/qualify.sh "$IACSTACK_LAB" extended` **instead of** the installation sequence above on a fresh private directory. It adds identity/revocation and transport checks, Continuous retry API and OnDemand retry browser/readback. Cleanup is separate and required even on failure. Human, SCM and host gates remain separate.

## Clean host and Scaffolder queue

To exercise the actual task broker with isolated identities, use a private lab directory outside the checkout. After installation and `lab/access.sh`, create `$IACSTACK_LAB/pack` and `$IACSTACK_LAB/host` as empty directories. Keep the lab variable absolute and use a fresh Node 24 process. From the integration checkout run the following commands.

```bash
npm run release:pack -- v0.3.0 "$IACSTACK_LAB/pack"
(
  cd "$IACSTACK_LAB/host"
  npm init -y
  npm install --ignore-scripts --legacy-peer-deps ../pack/*.tgz \
    @backstage/backend-app-api@1.9.1 @backstage/backend-test-utils@1.13.0 \
    @backstage/plugin-scaffolder-backend@4.3.2 @backstage/plugin-catalog-node@4.0.0 \
    @backstage/frontend-defaults@0.5.9 @backstage/plugin-catalog@2.2.0 \
    react@18.3.1 react-dom@18.3.1 react-router@7.18.8 react-router-dom@7.18.8
)
node --no-node-snapshot --import tsx lab/queue.cjs
```

The [queue exercise](../lab/queue.cjs) requires a working SQLite native module. It binds only to 127.0.0.1 and uses the installed backend, the official Scaffolder worker, the trusted template, synthetic Backstage credentials and a real scoped Kubernetes identity. The injected Catalog returns the reviewed fixture. SCM traffic goes to the local test transport. Confirm one authorized three-file proposal and zero extra writes for an outsider, stale preview and a second task. Keep this test-only service configuration out of deployed applications.

## Optional CD verification

```bash
bash lab/cd.sh "$IACSTACK_LAB" install
bash lab/cd.sh "$IACSTACK_LAB" fb0aeeae07c927a66f3c948d83dcf71e348a285d
bash lab/cd.sh "$IACSTACK_LAB" 8619e41738861164527b0d5088e64ada03653e54
bash lab/cd.sh "$IACSTACK_LAB" 7c777f2f48a09fd9738db461a6afd7ae9bb99383
```

This is an isolated preview of reviewed fixture content. The two lab proposals target a separate branch and remain unmerged. Do not configure a production app to follow PR heads. The [Scaffolder exercise](../lab/propose.ts) accepts a maintainer-provided integration token only in a deliberate separate call. It can open public PRs and is excluded from demo and CI. The recorded fixture paths are already reserved. Reuse the pinned commits instead of creating duplicate proposals.

## Optional read-only review

```bash
bash lab/review.sh "$IACSTACK_LAB"
bash lab/forward.sh "$IACSTACK_LAB"
# In another terminal set IACSTACK_LAB and use the loopback port printed above.
REVIEW_PORT=PORT node --import tsx lab/inspect.ts
```

The extra workflow builds a provider-free local plan, passes the Workflow UID to the CLI and binds the exact published bytes with --review-file. Only its count line is published as an inline Argo artifact. Its approval gate has no apply step. This is a review transport exercise only. Never use this fixture as an authorization or mutation workflow. Do not submit decisions from a test bot. A live decision trial requires a separately reviewed managed workflow with private artifact storage, real human approvers and an authorized sandbox.

## Optional development retry

Follow the [pinned retry exercise](retry.md#reproduce-in-kind) after comparing the baseline and before cleanup. It adds an executor to west without changing the controller version.

## Cleanup

Stop the demo and port-forward, retain sanitized measurements and screenshots, then run `bash lab/cleanup.sh "$IACSTACK_LAB"`. Delete only that private lab directory after confirming ownership. The token files and TLS key are sensitive. This process does not modify the controller repository or publish images.

## Additional development checks

Run [the presentation test](ux-verification.md) on a built checkout. For the separate evidence browser, create the following disposable local-only fixtures in a private lab directory. Use OpenSSL supporting explicit validity dates. Never point this fixture at an actual cluster or supply an actual token.

```bash
(
  set -eu
  umask 077
  cd "${IACSTACK_LAB:?private lab directory}"
  for file in testca.key fixture.key valid.crt expired.crt fixture.txt; do test ! -e "$file"; done
  openssl req -x509 -newkey rsa:2048 -nodes -keyout testca.key -out testca.crt -days 1 -subj /CN=BackstageLocalTestCA -addext 'basicConstraints=critical,CA:TRUE'
  openssl req -newkey rsa:2048 -nodes -keyout fixture.key -out fixture.csr -subj /CN=localhost
  printf '%s\n' 'subjectAltName=IP:127.0.0.1,DNS:localhost' 'basicConstraints=CA:FALSE' > cert.ext
  openssl x509 -req -in fixture.csr -CA testca.crt -CAkey testca.key -CAcreateserial -extfile cert.ext -days 1 -out valid.crt
  openssl x509 -req -in fixture.csr -CA testca.crt -CAkey testca.key -CAcreateserial -extfile cert.ext -not_before 20200101000000Z -not_after 20200102000000Z -out expired.crt
)
EVIDENCE_LAB=1 CHROME=/path/to/chromium CAPTURE="$IACSTACK_LAB/screens" npm run demo
```

For [resilience](../lab/resilience.ts) keep the certificates and use the two disposable Kind contexts after access setup and before the retry upgrade. Use the dedicated east kubeconfig explicitly. In a fresh lab, bind a short-lived operator token to an empty disposable Secret. Remove only this binding after the test writes its readiness marker. The relay uses loopback only. `ONLY_RELAY=1` skips identity and revocation checks for a transport-only rerun.

```bash
(
  set -eu
  umask 077
  export KUBECONFIG="$IACSTACK_LAB/east.yaml"
  test "$(kubectl config current-context)" = kind-iacstack-backstage-v1-east
  test "$(kubectl get nodes -o name)" = node/iacstack-backstage-v1-east-control-plane
  test ! -e "$IACSTACK_LAB/bound.ready"
  kubectl -n day2-operations create secret generic ux-token-lifetime
  kubectl -n day2-operations create token portal-operator --duration=20m --bound-object-kind Secret --bound-object-name ux-token-lifetime > "$IACSTACK_LAB/bound.token"
  node --import tsx lab/resilience.ts &
  probe=$!
  for i in $(seq 1 90); do test -f "$IACSTACK_LAB/bound.ready" && break; sleep 1; done
  kubectl -n day2-operations delete secret ux-token-lifetime
  wait "$probe"
)
```

For adoption testing, run `npm pack --workspaces` in the reviewed build and install both archives with `npm install --ignore-scripts --legacy-peer-deps` in a separate project outside the workspace. Match [the tested dependencies](development-checks.md). Verify package resolution under the new host, compare installed distribution files with the build and follow [registration](install.md). The development host used [the sample app](../demo/app.tsx), the [backend test services](../demo/lab.ts) with an explicit isolated scope and absent token, and the [Scaffolder extension point](../lab/trusted-actions.ts). Check that the outsider is denied, the mapped scope is unavailable and the fleet and Catalog routes show a partial fleet. Do not use test authentication in a deployed app. Discard private lab files, keys, kubeconfigs and tokens after cleanup.
## Versioned catalog browser replay

For the isolated keyboard regression, run `npm run build` followed by `CHROME=/path/to/chromium node lab/catalog-keyboard.mjs`. The component runs in a browser with external requests blocked. Its search, filtering and detail reads use the compiled backend over a synthetic registry and in-memory Git fixtures. This check has no cluster dependency.

[inspectCatalog](../lab/catalog-browser.ts) collects the non-publishing Playwright steps from the local host exercise. Supply an already signed-in Playwright page on a disposable 127.0.0.1 Backstage host, open on /iacstack. Register [the example definitions](catalog.md) at real local pins in a private Git fixture with no remote. Use a new page for each lab principal. Call `await inspectCatalog(designerPage, 'design')` and `await inspectCatalog(squadPage, 'consume')`. Use English, the default Linux Web Server v1 fields, an unused payment-lab service, no published v2 and separate design and consume accounts. For scale checks, add 320 uniquely named offerings with reviewed fixture commits, page forward, search item 319 and inspect its fields.

The helper stops at preview. It intentionally omits publishing, approving and applying. Run any submit tests with a separately isolated transport and verify each resulting Git blob against the preview. The [qualification record](release-0.2.0.md) describes the environment exercised. The extracted helper was type-checked separately. It does not bootstrap an identity provider, a Git server or a controller.
