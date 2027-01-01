# IaC Stack for Backstage v0.5.0

Published beta for isolated evaluation and acceptance testing. Not yet recommended for production because it is in beta. [Download v0.5.0](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.5.0) · [Português](https://github.com/iacstack/backstage-plugin-iacstack/blob/main/docs/pt-BR.md).

## What changed

- Use My Requests to follow independently authorized destination workflows, immutable delivery receipts, per-resource progress and group history.
- Integrate GitHub and GitLab through optional host bindings, or delegate publication to the customer's configured, authorized Scaffolder flow. A returned PR or MR is a delivery receipt, not proof of merge or execution.
- Read normalized operational status from Controller v0.9.1 in the optional, isolated observation profiles. Human decision, delivery, write authorization and verified effect remain separate. Composition drift is independent of unaffected siblings. The ordinary and Composition readers retain different scope boundaries.

## Installation

Use the [two matching archives](https://github.com/iacstack/backstage-plugin-iacstack/blob/main/docs/install.md#install-the-github-archives). For an upgrade, [stop old processes and back up the journal before migration](https://github.com/iacstack/backstage-plugin-iacstack/blob/main/docs/backstage-050.md#host-upgrade-rehearsal). Keep writes disabled and verify host authorization before use.

## Validation scope

- [Kind with the final archives](https://github.com/iacstack/backstage-plugin-iacstack/actions/runs/53139824777) used Controller v0.6.0. On Backstage 1.58.0 with Yarn the page and Infrastructure tab opened, and the guest without permission was denied.
- The optional [v0.9.1 Controller profiles](https://github.com/iacstack/backstage-plugin-iacstack/blob/main/docs/controller-profiles.md#operational-status-091) were tested with fixtures, not a live v0.9.1 installation. These read-only profiles grant no fleet access, Change Review, direct submission, approval or retry permissions.
- Live GitHub/GitLab delivery, a human review and a full host upgrade were not qualified.

## Host dependency advisory

The upstream [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) affects the React Router 6 dependency resolved by the targeted Backstage host. Neither plugin bundles the router. Review the production dependency audit and host compatibility independently. The test host also reported a peer dependency warning. Check the host dependency graph separately before deployment.
