# Controller profiles for Backstage 0.5.0

The [backend manifest](../plugins/backend/src/versions.ts) records the input artifacts for each released Controller. A host can read `controllerCompatibility.releaseProfiles` from the backend package. Both entries remain **unqualified** until tested with the installed chart, runners, integrations, policies and identities. The [adapter design](design/rfc-controller-adapters.md) describes the independent capability checks.

| Controller | Source and contract | Read support | Write boundary |
| --- | --- | --- | --- |
| v0.6.0 | Existing immutable legacy image and source | Legacy readers | Existing operation gates and wire format |
| v0.8.0 | Existing development profile | Verified native readers | Existing per-target gates |
| v0.8.5 | [3234ab1](../conformance/controller/0.8.5/3234ab1/contract.json) | Seven namespaced families in v1alpha1. A module needs an explicit non-root path. | Ordinary IaCStack, canonical workflowRef and explicit path |
| v0.8.7 | [2fea711](../conformance/controller/0.8.7/2fea711/contract.json) | All seven families in both v1alpha1 and v1beta1. An omitted path means the repository root. Readers reject simultaneous workflowRef and pipelineRef. | Same v1alpha1 writer as v0.8.5 |
| v0.8.7 experimental | [aac4e1b](../conformance/controller/0.8.7/aac4e1b/contract.json) | Previous experimental pins only | Same experimental gates as before |

Both released profiles store v1alpha1. Alias and path normalization apply to the read projection only. Decisions and retries retain the original evidence. Public output bindings are references between ordinary stacks. They convey no entitlement to author a Controller catalog, create a Composition, read impact or inspect retained attempts.

## Configure the exact profile

Choose `p = controllerCompatibility.releaseProfiles[version]` and the approved runner from `p.runners`. Use the full source SHA, lowercase digest strings without a prefix and a digest-pinned Deployment image. The profile records the official OCI digests of the chart, controller and available runners, the Linux amd64 CLI archive checksum, the verified reader bundle and the released typed-input workflow examples.

| Operational scope | Destination | Value |
| --- | --- | --- |
| deployment.version | nativeRuntime.version | p.version |
| deployment.native.revision | nativeRuntime.sourceRevision | p.revision, 40 hexadecimal characters |
| deployment.native.controllerSHA256 | nativeRuntime.controller | p.controllerSHA256 |
| deployment.native.runnerSHA256 | nativeRuntime.runner | Selected p.runners digest |
| deployment.native.crdsSHA256 | nativeRuntime.crds | p.crdsSHA256 |
| deployment.native.bundle | nativeRuntime.bundle | p.readers.manifest |

Keep the existing 64-character destination attestation in `nativeRuntime.revision`. Use the same fields for a delegated destination. Both released images require their matching source. A release SHA or image combined with a different profile fails closed, including when the CRD bytes match the experimental snapshot. Older custom v0.8.5 deployments and detached development attestations keep their prior gates. An experimental v0.8.7 deployment still needs the exact aac4e1b revision and matching CRDs.

The host verifies provenance, installs the reviewed artifacts, binds engine and workflow integration hashes, and sets `readersVerified` only after acceptance. The hashes under `p.examples` identify upstream example files. Actual operations require the approved integration hash for the target, plus matching engine, alias, UID, generation, ControllerClaimV1 and operation grant. Keep the destination offering allowlist, engine list, claim protocol, policy and admission checks. Detached Git authoring uses this reviewed configuration without cluster credentials. Recheck it at merge and sync.

Live authorization also requires the deployed image to match exactly, the observed generation to be current, all requested replicas to be updated and ready, and discovery to match each required namespaced kind exactly once. Unknown profiles and incomplete discovery cannot activate commands. Never retry through another API or delivery transport.

## Evidence and limits

After building or restoring the candidate, run `bash scripts/check-controller-release.sh` for the legacy image and `node scripts/check-native-releases.mjs` for the native metadata. The latter uses GitHub CLI, curl and Docker Buildx. It checks published release tags and commits, CLI asset metadata, OCI manifest digests, reader lock and source files. It computes the CRD digest over the seven exact raw YAML files in ascending path order, without separators. It also checks served and storage versions, alias rules, source paths and admission defaults.

The existing validate job checks the compiled contract matrix with `bash lab/int087.sh "$archiveDirectory" --contracts-only` after archive verification. The default command without the option also starts the loopback Backstage host and requires a working better-sqlite3 driver. The matrix uses simulated SCM and Kubernetes responses. The manual Kind job rechecks release metadata and retains its v0.6.0 deployment lane. Installed native and dual-engine qualification remains separate.

The [v0.9.0 development vectors](../conformance/controller/0.9.0/revision.json) are an exact copy of [Controller platform-v1 at 3d22f74](https://github.com/iacstack/iac-stack-controller/tree/3d22f74182315d079e5d10d930ebbf008727869f/tests/contract/conformance/platform-v1). Their [source contract](https://github.com/iacstack/iac-stack-controller/blob/3d22f74182315d079e5d10d930ebbf008727869f/docs/design/rfc-013-platform-intent.md) and synthetic checks exercise template and child identity, partial status, impact and history. These fixtures do not activate a v0.9.0 deployment. A future profile requires a separate review of discovery, artifact pins, permissions and installed behavior.

## Controller 0.9 development interoperability

The Controller [source check at 18f993b](https://github.com/iacstack/iac-stack-controller/tree/18f993bf79404ddc90fe3e302e07baadc94720c2) preserves all platform-v1 vectors above. The optional CRD requires the exact name, stable semantic version and package digest in `spec.templateRef`. There is no Git commit field in that reference or the audience catalog. The protected operator mapping must supply the immutable template commit separately. Keep the binding in the preview stamp and verify `status.template.commit` on readback. The workload source revision is a different pin. If the operator cannot guarantee the immutable mapping through admission, **keep delivery disabled**.

The [internal adapter](../plugins/backend/src/platform.ts) reads only the approved installation and audience ConfigMaps. Its preflight checks a JSON package against its own bytes and reviewed commit, schema and child IDs. It limits input to a subset of the public schema and uses the same one-parent manifest for Git and create-only delivery. The create receipt remains pending until the exact UID, generation, admitted spec and template are observed. A confirmed Git review alone cannot establish admission. There is no code path from this adapter to a child writer.

The [evidence readers](../plugins/backend/src/platformEvidence.ts) project Controller-provided consumer assessments and retained windows. A direct receipt has no parent. A composed receipt requires the frozen parent, child and package identity. Never join historical data by a reused name. An expired cursor restarts pagination. Missing evidence is unknown, including missing timestamps or checks without verified readback. The readers neither submit checks nor retain an execution database.

These adapters are exercised with [local contract tests](../tests/platform.test.ts). There is no installed 0.9 profile, runtime dispatch or live catalog conversion in this build. The HTTP catalog rejects an explicit composition request before the legacy renderer. The target detail reports capability availability separately. Live wiring, per-source authorization, catalog import and full presentation in Studio, My Requests, Operations and Change Review still need the reviewed runtime and independent testing.
