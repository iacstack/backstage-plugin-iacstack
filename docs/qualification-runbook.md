# Development, qualification and release runbook

[v0.2.0](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.2.0) is published and requires controller v0.6.0 only. [Historical qualification](release-0.2.0.md) distinguishes 107 Node tests, browser/Kind evidence and limitations. The next release follows [CI/CD](ci-cd.md), using one staged official candidate; this document does not authorize a release.

For the **Backstage 0.5.0 candidate**, read the [observed results and gaps](release-0.5.0.md#evidence-and-gaps). Keep historical Controller checks separate. Before rehearsing an upgrade, [test restore and stop all old writers](requests.md#host-migration).

## Layered checks

| Scope | Entry point | Gate |
| --- | --- | --- |
| Unit, contract, SCM transport, frontend projection | `npm ci --ignore-scripts; npm run lint; npm test; npm run build; npm run release:pack -- vX.Y.Z "$RUNNER_TEMP/release"` | PR and exact main CI (version from matching workspace manifests). Do not clone controller's own scenario matrix. |
| Static workflows, release guards, lab scripts and local documentation links | `actionlint`, `python3 -B scripts/test_release_guard.py`, `bash lab/check.sh` | Each PR; offline fixtures and local links, no cloud. |
| Accessible catalog and scoped paging | `CHROME="$(command -v google-chrome)" node lab/catalog-keyboard.mjs` | Existing CI fixture; keep authorization before counts/details. |
| Runtime dependency review | `npm audit --omit=dev --audit-level=high`, plus review complete `npm audit` report | High/critical production findings block; record each advisory, installed parent, exploitability, mitigation and disposition of all others including tooling; no audit ignore or forced package changes without approval. |
| Backstage 0.5 and Controller I6 | [Linux preparation](lab.md#controller-i6-preparation) on the exact reviewed development SHA | Compare the two source identities, vector checksums and compiled preview. Keep isolated engine setup and actual delivery evidence separate. |
| Two-context baseline, role denial, fleet/CLI, transport resilience, retry | `bash lab/qualify.sh "$IACSTACK_LAB" extended` via [Kind workflow](../.github/workflows/kind.yml) | Extended release lane on the staged exact main artifact (no rebuild). Development baseline is not release evidence. Two disposable clusters; fail on failed case; cleanup always. |
| Catalog/host, review, SCM and upgrade | Matrix below | Manual in an authorized sandbox; not implied by CI or fixture. |
| EKS identity and TLS/RBAC | [EKS smoke](eks-smoke.md) | Optional targeted cloud check, not a release claim or required for generic Kubernetes support. |

## Exact candidate promotion

1. Obtain official controller v0.6.0 published non-draft/non-prerelease tag, source commit, controller OCI digest, matching CRDs, runner and CLI. Compare the actual released contract to the tested development pin; update compatibility mapping **only** after review. Validate named Deployment image, all replicas and discovery; inspect runner alias and CLI provenance independently. Freeze plugin SHA and both archive hashes from the official main CI artifact.
2. Use successful main CI evidence for fast checks; dispatch one extended Kind qualification on its exact staged tarballs and the actual controller image/runner/CLI, not merely a matching version label. Use that same run for G2; do not repeat because packaging or publication is reviewed. Record test cases by layer: PASS / FAIL / NOT RUN, exact inputs, timestamps and sanitized observations. If SHA or artifact changes, re-run affected checks; a previous candidate's evidence is not transferable silently.
3. Complete independent human checks in a real existing Backstage host: sign-in resolver, permission framework, one verified low-privilege Kubernetes subject per actor and cluster, real task queue, audit sink, short-lived credentials, scope denial, revocation and partial endpoint failure. Never use synthetic lab auth/queue to claim production qualification.
4. Run SCM tests in authorized disposable repos for claimed providers. Check exact preview bytes, base/path, protected branch, actor, independent PR/MR merge, CD sync revision and controller Ready/Verified, verified provenance links. Simulate lost response, collision, revoked permission and rate limit. GitHub sandbox PR #9 was closed without merge; Enterprise/GitLab simulated. Keep unsupported providers unavailable. Do not automatically merge or push base.
5. Test separate human approve/reject against the correct saved plan and required change fields; verify only the approved execution can obtain technical authorization/claim; rejected/stale/mismatched/unauthorized requests cannot apply. Scripted delivery-only review is not the human gate. Inspect structured evidence and retention without revealing secrets. Use existing [review fixture](lab.md#optional-read-only-review) for transport only. Repeat [catalog browser steps](lab.md#versioned-catalog-browser-replay) for designer and squad after clean installation.
6. Install both archives in a disposable existing Backstage host, verify package bytes and independent module registration; start from previous v0.1 host, upgrade both packages and approved deployment overlay together with controller v0.6, verify explicit legacy mapping and new offering flows, then roll back host packages/configuration against a compatible isolated baseline. Preserve existing Git proposals and Kubernetes requests; no mutation on rollback. Never claim runtime v0.5 compatibility for v0.2.
7. Review the manifest and exact staged run/attempt/artifact, and obtain explicit human G2 before dispatching [the sole promotion workflow](../.github/workflows/release.yml). Main CI prepares the official candidate once, before G2; promotion neither builds nor repeats tests. Verify main=tag commit, uploaded draft archive hashes and downloaded assets. Successful packaging alone does not prove Kind/host qualification, nor vice versa; preserve the claimed support and limitations. No npm/marketplace publication here.

### Qualification manifest (record privately; publish only sanitized summary)

- plugin SHA / official main validate run+attempt, artifact ID and Actions digest / SHA256SUMS digest / exact Kind qualification run / controller release tag + commit + image digest / CRD and runner image + CLI checksum / host dependency lockfile identity / two archive checksums.
- Scope and results by case: unit/contract/SCM/browser, two-cluster baseline, retry Continuous `NoChanges`, retry OnDemand `RunSucceeded`, role separation/transport, real host/SCM/human review, upgrade/rollback, optional EKS.
- For each case: environment, exact scenario, timestamp, evidence link/checksum, actor category, outcome and failure reason; retain failed attempts and retest evidence. Never upload tokens, raw private plans, kubeconfigs, credentials, unrestricted logs or production data.
- Runtime and full development dependency audit, triage and review of moderate and high findings; release notes/known limitations; documentation/ADR review; maintainer approval and specific SHA/manifest/artifact/qualification IDs.
- Missing case = NOT RUN; do not convert to passed based on a different candidate, proof-of-concept or controller-only test.

Dynamic outputs remain v0.3. No new product behavior or support is introduced by these process instructions.
