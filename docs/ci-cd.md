# CI/CD and immutable release path

## Development and qualification

Start with [AGENTS.md](../AGENTS.md), [architecture](architecture.md), [ADRs](adr/README.md), and the [qualification runbook](qualification-runbook.md). The maintainers' process is manual: Triage → Design/G1 → Implement → Qualify → Document → Publish/G2 → Improve/G3. The product's public tests and runtime contract remain the source of truth. Review and record G1 before implementation; never silently replace accepted ADRs.

| Stage | Entry point and evidence |
| --- | --- |
| Implement | [.github/workflows/validate.yml](../.github/workflows/validate.yml), on PR and main push. No duplicate feature-branch push trigger. Workflow syntax, lab shell and links, offline release guards, lint, 107+ Node tests as the product evolves, cloud probe type-check, one build, browser keyboard fixture, high/critical runtime audit, actual release pack and member/checksum verification. |
| Development preparation | [Controller I6](lab.md#controller-i6-preparation) uses a separate manual path on the reviewed development head. The default checks the source chart and compiled plugin. A single hosted Kind engine is opt-in. Neither mode counts as a release run. |
| Qualify | [Kind qualification](../.github/workflows/kind.yml) with extended and the exact staged main artifact/run; one suite, with the candidate's dist restored instead of rebuilt. No duplicate lint/unit suite. Baseline with no candidate identifiers is for development only. [Real host/SCM/upgrade evidence](qualification-runbook.md) is separate; don't repeat a passed case on the same SHA, artifacts and scope absent changed inputs or a diagnosed failure. |
| Optional cloud | [EKS smoke](eks-smoke.md) (explicitly approved targeted transport/RBAC; not required by default). No Kind/EKS provision for editorial validation, package rehearsal or promotion. |
| Document | [Release qualification](release-0.2.0.md) is historical; for a future version create the corresponding `docs/release-X.Y.Z.md` from actual evidence and limitations. Include only sanitized material, no tokens, credentials or raw private logs. |
| Publish | Exact staged artifact + successful extended Kind run + documented independent acceptance and G2. [GitHub release](../.github/workflows/release.yml) promotes existing bytes, never recompiles. |

If an explicit small change does not affect runtime, use the maintainer-approved targeted qualification scope; retain evidence and limitations. This still does not create or approve a new release. Every new release uses the extended staged-candidate Kind lane. For prior evidence on an identical SHA/inputs, reuse the original run; for changed SHA or input, document the invalidated scope and repeat only the affected case. If packaging expires, restage explicitly; the new artifact requires identity-bound qualification and G2 rather than silently treating a new artifact ID as the old one.

## Prepare once

Merge only reviewed product changes with the expected CI checks. Update both workspace versions and the lockfile consistently; use stable SemVer. Add the version-specific public release report before preparing the exact main candidate. The main **validate** run builds once and checks the two npm tarballs with `scripts/release-pack.mjs` (expected members, bytes, LICENSE, NOTICE). The strict archive guard rejects unsafe members, extra files and mismatched identity/checksums. No extra package dry-run or tag-triggered build. When the version tag already exists, the CI may validate the code but cannot stage or publish that release. When it is absent, CI verifies the published controller mapping using the actual built backend version/commit/image digest and stages the checked archive bytes for seven days. No registry writes or public draft release from prepare.

Record the successful main workflow run ID and attempt, the artifact ID, Actions artifact SHA-256 (without its prefix), SHA-256 of SHA256SUMS and the two individual archive digests from its summary. If the artifact is missing, expired or invalid, use a single explicit **validate** dispatch with `reviewed_sha` equal to current exact main and an unreleased version. Do not restage a healthy candidate. A branch SHA, failed run or duplicate/expired artifact is not a candidate.

Use the authorized **Kind qualification** workflow on main with `suite=extended`, `candidate_run` and `candidate_artifact_id`. It checks source/receipt, verifies the published controller, restores only the verified package dist files, and tests the same candidate in two disposable contexts. Record its run ID. It does not package or rebuild the plugin. Complete independently required host/SCM/human/upgrade cases once against the same downloaded archives in an authorized environment. Report PASS, FAIL, NOT RUN and scope; synthetic identity/SCM, emulation or successful baseline do not count as real independent/provider qualification. Never expand claims to unverified providers.

## G2 and promotion (human only)

Collect the exact source SHA, controller/tag/digest and runner/CLI pins, staged run/attempt/artifact ID + digests, successful extended qualification run ID, host evidence and limitations, release notes, security/license review, and decision. The maintainer explicitly approves those exact inputs (G2); neither this document nor a green build grants approval.

Only after G2, manually dispatch **GitHub release** on main with:

- `reviewed_sha`: full approved source SHA
- `candidate_run`: successful main validate run ID
- `candidate_artifact_id`: exact approved immutable Actions artifact ID
- `approved_artifact_sha256`: approved archive-of-artifacts SHA-256 (64 hex characters)
- `approved_manifest_sha256`: approved SHA-256 of SHA256SUMS
- `qualification_run`: successful extended Kind release qualification on the exact artifact
- `confirm_tag`: exact approved `vX.Y.Z`

The workflow verifies source repo/branch/SHA, candidate run path/event/conclusion/attempt, artifact ID/source/digest/expiry, qualification run path/SHA/extended artifact ID, main and absent tag, release notes and hashes before any release creation. Create or resume only a draft with identical identity/notes, refuse unexpected assets, compare all existing stored bytes **before** uploading missing assets, compare every stored asset again, then mark Latest. It uses job-scoped GitHub token only. There is no npm publication, external marketplace action, personal PAT, local publish, tag push trigger or alternate packaging route.

If uploading interrupted, retry the same reviewed inputs while unpublished and after reviewing the failure; do not overwrite mismatched drafts. If publication succeeded but anonymous download verification failed, inspect the existing tag/release and downloads (read-only), do not run promotion again. The job rechecks tag/source, Latest ID and anonymous public downloads byte-for-byte. Never overwrite or recreate an existing tag. v0.2.0 is unchanged by this consolidation; actual future staging/promoting an unreleased version requires a separately authorized release.

## CI changes and safeguards

The process check uses actionlint, local documentation verification, shell syntax, and focused synthetic negative tests for wrong/failed runs, candidate identity, mismatching artifact hashes, unsafe/unexpected archives, qualification linkage and draft reuse. These fixtures do not create a release or call AWS. GitHub protections and OIDC permissions remain unchanged. No product code or API changed.
