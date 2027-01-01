# IaC Stack for Backstage v0.5.0

Release candidate notes. Publication and qualification are not implied by this file.

## What changed

- Use My Requests to follow independently authorized destination workflows, immutable delivery receipts, per-resource progress and group history.
- Integrate GitHub and GitLab through optional host bindings, or delegate publication to the customer's configured, authorized Scaffolder flow. A returned PR or MR is a delivery receipt, not proof of merge or execution.
- Read normalized operational status from Controller v0.9.1 in the optional, isolated observation profiles. Human decision, delivery, write authorization and verified effect remain separate. Composition drift is independent of unaffected siblings. The ordinary and Composition readers retain different scope boundaries.

## Installation and validation

Follow [installation](install.md), [migration](backstage-050.md) and [controller profiles](controller-profiles.md#operational-status-091). Back up the journal, start with writes disabled and verify the host's authorization rules. The release workflow stages and verifies the frontend and backend archives; install only matching released versions after publication.

The optional Controller v0.9.1 profiles are read-only, explicitly pinned and isolated. They do not add native runtime support, fleet access, Change Review, direct submission, approval or retry permissions. Older profiles stay unchanged. Local fixture tests and TypeScript builds are not qualification of a real host, Controller installation or SCM provider. Record actual qualification against the exact candidate separately.

## Host dependency advisory

The upstream [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) affects the React Router 6 dependency resolved by the targeted Backstage host. Neither plugin bundles the router. Review the production dependency audit and host compatibility independently. The previously documented v0.4.0 exception does not authorize distribution or host deployment of this candidate; a current review and explicit release approval are required.
