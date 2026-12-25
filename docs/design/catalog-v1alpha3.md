# Catalog V1Alpha3

Development design. Availability depends on independently verified runtime and artifact pins.

- [ADR 0011 · native-offerings-and-runtime-matrix](../adr/0011-native-offerings-and-runtime-matrix.md) · Accepted

Catalog v1alpha2 remains immutable. New records opt into native-json-v1 at the root. The Kubernetes resource keeps iacstack.io/v1alpha1. OnDemand requires Retain and no schedule. Continuous may write on first sync even with ReadOnly scheduling. A dependency must provide durable readiness. No runtime value transfer through dependsOn.

Preflight independently verifies repository, relative path, release, revision, workflow, grant and deployment matrix. Recompute the same bytes at submission. Incomplete pins keep native publication disabled. Operations reads typed stacks without exposing inputs. An incompatible record can expose authorized identity only.

## Destination activation

Configure nativeRuntime on the central destination only after independent verification. Supply the manifest SHA-256 as bundle, 64 lowercase hexadecimal characters for each revision, controller, runner and crds pin, readersVerified set to true, approved engines and offering digests, and the checker availability flag. An operator attests this mapping. The portal does not fetch or attest the deployed binaries. Remove the grant to stop new publications. Retain compatible readers for existing records.

The offering uses portal.iacstack.io/v1alpha3, wireProfile native-json-v1, Retain and an exact source tuple of repository, relative path, release, revision, engine and workflow. The server resolves the selected release through the configured GitHub or GitLab host on preview and again before submission. A moved tag blocks publication. A designer can simulate a draft without cluster access. A constrained collection requires an enumerated value. Leave optional values absent unless supplied. Do not convert a legacy string to a boolean. Native publication is separate from the operational override path, which still accepts legacy strings.

| Mode | Scheduled check | First sync |
|---|---|---|
| OnDemand | None | Idle |
| Continuous | None | May write |
| Continuous | ReadOnly and interval | May write |
| Continuous | Reconcile and interval | May write |

Use the catalog preview to review each destination and the resulting YAML. A scheduled read-only inspection grants no repair permission. Treat an unavailable native review, unsupported step, missing owner, changed UID or stale evidence as insufficient for an action. Tekton support here is scoped to evidence. Dynamic output bindings remain deferred.

An offering may declare allowedOverrides only as finite enum rules for declared, present, non-context inputs. Include the base value. A second destination allowlist, overrideOfferings, must explicitly pin the same offering digest. Omission denies publication of those rules. A published enum does not grant permission to submit a RunRequest.

In Studio choose the first-sync mode and cadence before selecting a binding. Enumerate arrays or objects as a JSON list of choices. A new version preserves the pinned original. A composite that adds a native child uses the v1alpha3 envelope and keeps each child on its own encoder. An OnDemand child cannot serve as a readiness prerequisite. Simulation does not require cluster access or authorize publication.
