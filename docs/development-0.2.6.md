# Development evidence for v0.2.6

Implementation `52b911c01f31d36490880436c49a49a85506dd36` continues [PR #13](https://github.com/iacstack/backstage-plugin-iacstack/pull/13) from `b4db0c7175a7543d23f587bf4a31e43f789de73a`. The [previous four-area checks](development-0.2.5.md) apply only to that checkpoint. This run focused on [the new catalog path](central-catalog.md). It used no Kubernetes credentials, cloud resources or controller candidate.

## Local development results

| Check | Result |
| --- | --- |
| Node | 122 passed, zero failed and zero skipped. Includes ten [central catalog tests](../tests/libraries.test.ts) with the documented overlay and a loopback HTTP entry point. |
| Package | Build, lint, strict test type checks, archive guard and installation of both local archives into an isolated Node 24 host passed. Verified 17 frontend and 37 backend archive members. These archives are development builds only. |
| Input safety | Empty schema, omitted optional fields, required fields, explicit false and zero, conflicting roles, missing group evidence, unauthorized versions and children, context substitution, type errors, unknown values, invalid names, collisions, traversal, stale preview, pin and base changes checked. Native array and object inputs rejected. |
| Browser | Native Backstage and Edge, designer without fleet or deployment grants, two separate squad sessions and one multi-target session. Search grew from 326 to 329 definitions. The separate keyboard fixture checked 320 authorized results with pagination. |
| Runtime dependency audit | Eight moderate findings through PrismJS and uuid. No high or critical findings. No forced dependency downgrade. |
| Security boundary | Verified denial of direct Operations, Review and cross-role requests. The lab supplied canonical principals and host permission decisions. Group resolution and ambiguity were exercised in contract tests. No corporate IdP test. |

## Registration and use

The browser called a loopback task endpoint and the registered Backstage Scaffolder action. The lab simulated task scheduling, provider responses and Git review. Independent local Git repositories stored the actual files. The harness compared the proposed paths and bytes with previews. The three definition commits advanced only the lab catalog after inspection. Both deployment branches stayed unmerged.

| Local Git object | Observed result |
| --- | --- |
| `e9c8c076666a5002760d64806f294f145e8c08a5` | Platform baseline with an empty schema simulated `inputs: {}`. |
| `b21df179d97184d2da248e706455578a121695bd` | Message queue with trusted owner, optional namespace, required integer shards and boolean default false. |
| `ac220a66a1115f427e8a7abc08b7b5cd93fbb171` | Message platform v1 pinned both offerings, bound public context and generated a two-node DAG. |
| `5fa444f37cf588a0cded5325b8b2c0d6c4b7a967` | Payment repository received two YAMLs for payment-prd. An omitted namespace input stayed absent. |
| `efdebe62ce5fa31cbacff7ace513842ce4dc1fba` | Orders repository received two YAMLs for orders-prd. The module received namespace `logical`. Actual metadata stayed in orders-prd. |

Both request branches used the same definition digest `f5864b4ce9fc2203bfb0efdf669e99b21cbdc3be62b2a19c6eae953a48431a2c`. A checkout converted LF to CRLF and failed verification. Restoring the approved bytes allowed the author to reopen v1 and compare an unsubmitted v2. The final archive recheck exercised that edit, both squad proposals, explicit destination selection and the schema layout. Initial design captures and commits precede final validation and layout refinements. The sample module and workflow aliases illustrate the contract only. The lab never executed these modules or created an external PR.

[Studio](media/v026/01-Studio.png) · [Empty schema](media/v026/02-Empty-schema.png) · [Field bindings](media/v026/03-Schema.png) · [Builder](media/v026/04-Builder.png) · [Simulation](media/v026/05-Simulation.png) · [Catalog](media/v026/06-Catalog-payment.png) · [Orders request](media/v026/07-Request-orders.png) · [Payment YAML](media/v026/08-YAML-payment.png) · [Orders YAML](media/v026/08-YAML-orders.png) · [Destination selection](media/v026/09-Destinations.png)

## Integrated qualification checklist — pending

1. Obtain the published controller v0.7 tag, exact chart, CRDs, CLI and runner digests. Compare native source references, supported aliases and execution contracts against those published artifacts. Keep the existing runtime gate closed until the binding change is approved and tested.
2. Use the reviewed staged plugin and isolated contexts. Recheck the same individual and composed definitions against admission and the controller. Verify the native reference and documented alias separately, reject an unknown alias, and assert every wire input is a string. Include empty inputs, zero, false and a reference-only secret.
3. Confirm the approved SCM receipt, protected merge checks for duplicate live identities, independent review and GitOps sync. Verify the actual dependency order, mapped identity, evidence, approval, negative RBAC, retry eligibility and partial connectivity with the final runtime.
4. Record each result with artifact SHA, actor type, target, expected and observed behavior, evidence link, limitations and pass/fail/skip counts. Obtain independent acceptance and G2 before any promotion. No release of v0.2.5, native JSON inputs or cross-stack outputs is included.
