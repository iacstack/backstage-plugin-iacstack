# Catalog V1Alpha3

Development design. Availability depends on independently verified runtime and artifact pins.

- [ADR 0011 · native-offerings-and-runtime-matrix](../adr/0011-native-offerings-and-runtime-matrix.md) · Accepted

Catalog v1alpha2 remains immutable. New records opt into native-json-v1 at the root. The Kubernetes resource keeps iacstack.io/v1alpha1. OnDemand requires Retain and no schedule. Continuous may write on first sync even with ReadOnly scheduling. A dependency must provide durable readiness. No runtime value transfer through dependsOn.

Preflight independently verifies repository, relative path, release, revision, workflow, grant and deployment matrix. Recompute the same bytes at submission. Incomplete pins keep native publication disabled. Operations reads typed stacks without exposing inputs. An incompatible record can expose authorized identity only.

## Destination activation

Configure nativeRuntime on the central destination only after independent verification. Supply the manifest SHA-256 as bundle, 64 lowercase hexadecimal characters for each revision, controller, runner and crds pin, readersVerified set to true, approved engines and offering digests, and the checker availability flag. An operator attests this mapping. The portal does not fetch or attest the deployed binaries. Remove the grant to stop new publications. Retain compatible readers for existing records.

The offering uses portal.iacstack.io/v1alpha3, wireProfile native-json-v1, Retain and an exact source tuple of repository, relative path, release, revision, engine and workflow. The server resolves the selected release through the configured GitHub or GitLab host on preview and again before submission. A moved tag blocks publication. A designer can simulate a draft without cluster access. A constrained collection requires an enumerated value. Leave optional values absent unless supplied. Do not convert a legacy string to a boolean. Native RunRequest choices are the intersection of the live rules and the target grant. JSON collections and scalar types retain their wire representation. Legacy targets keep string choices.

| Mode | Scheduled check | First sync |
|---|---|---|
| OnDemand | None | Idle |
| Continuous | None | May write |
| Continuous | ReadOnly and interval | May write |
| Continuous | Reconcile and interval | May write |

Use the catalog preview to review each destination and the resulting YAML. A scheduled read-only inspection grants no repair permission. Treat an unavailable native review, unsupported step, missing owner, changed UID or stale evidence as insufficient for an action. For Tekton, require a published, digest-bound preview for a managed decision. [ADR 0012](../adr/0012-public-output-composition.md) proposes explicit output bindings for an opt-in 0.8.5 destination. See the [walkthrough](../golden-path-085.md).

An offering may declare allowedOverrides only as finite enum rules for declared, present, non-context inputs. Include the base value. A second destination allowlist, overrideOfferings, must explicitly pin the same offering digest. Omission denies publication of those rules. A published enum does not grant permission to submit a RunRequest.

In Studio choose the first-sync mode and cadence before selecting a binding. Enumerate literal arrays or objects as a JSON list of choices. Leave the enum absent for output-only collections. A new version preserves the pinned original. A composite that adds a native child uses the v1alpha3 envelope and keeps each child on its own encoder. An OnDemand child cannot serve as a readiness prerequisite. Simulation does not require cluster access or authorize publication.

## Operational grants

A deployment at v0.8.0 or v0.8.5 requires an image pinned by controllerSHA256 and a native record with bundle, readersVerified, revision (40 lowercase hexadecimal characters), controllerSHA256, crdsSHA256, runnerSHA256 and integrationHashes. The bundle matches conformance/lock.json. The operator verifies the release, readers and digests. Discovery and deployment rollout must agree before operating. Each target.native grants uid, generation, integrationHash, engine, operations and values. Withdraw the grant when any pin changes. No automatic upgrade of legacy grants.

Grant retry separately. Require a closed attempt, current generation, ControllerClaimV1, enabled authorization and the original effective choices in the current allowlist. The browser cannot supply new values for a retry. Grant check and requests separately. Reading check history requires list on iacstackcheckrequests. Creating a check requires create and get. Use a dedicated checker and confirm its capability. A lost response is recovered by immutable request name. A missing result, event ID or confirmed closure cannot prove success. Check observations are separate from run history. The absence of check permission never becomes reconcile permission.

Tekton evidence identifies the parent, owned TaskRun, Pod and individual step. Step tokens are scoped to the child and step. Keep ambiguous ownership and missing logs unknown. Unsupported gate types remain unavailable.

For a Tekton managed review, the host may opt into a scope-local tektonReviews array with stackUID, workflowUID, planID and content. Only publish sanitized plain text explicitly approved for the reviewer scope. Enable plan in artifacts. Keep entries private to the backend, remove expired entries and never store a saved plan or execution data in this list. Review requires the exact published bytes, the matching live PipelineRun, owned successful plan TaskRun, pending approval CustomRun and current controller receipt. The portal never reads a Kubernetes Secret. Missing or ambiguous publication disables the action. A submission repeats verification and uses the normal immutable approval request.
