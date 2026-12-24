# IaC Stack for Backstage v0.1.0

First GitHub integration release for evaluation. Install the frontend and the backend archive at the same version. The Scaffolder extension is part of the backend. See [installation and least privilege](install.md), [Português](pt-BR.md), [provider controls](scm.md) and [the release assets](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.1.0). No npm publication or directory listing. Production readiness requires environment-specific controls and human validation.

## Compatibility and focused qualification

The starting point was [b4dbbc3](https://github.com/iacstack/backstage-plugin-iacstack/commit/b4dbbc3810585c0ad0bc357010852585b560ff33). Its [82 tests and resilience results](development-checks.md), [earlier 100-stack comparison, Argo CD sync and history](scm-verification.md) and [browser checks](ux-verification.md) retain their original scope. The release adds an explicit closure regression. The maintenance sample still shows Unknown when observed generation is absent.

| Surface | Result and boundary |
| --- | --- |
| Controller v0.5.0 | Published baseline with matching CRDs and runner. Retry unavailable. In Kind, one verified OnDemand operation with nine steps and claim, concurrent reconcile 200/409 and Ready/NoChanges. |
| Controller [af0d649](https://github.com/iacstack/iac-stack-controller/tree/af0d649836f501a9d2e931a20eec309da84dc689) | [Experimental retry profile](retry.md) with matching CLI and CRDs. This is the only enabled mutation in that profile. No general compatibility claim for the next release. Local controller digest `sha256:94ab428374a64d438c24bf1d4c3c2a9c10070f0e90126a6379f4fecabe69c162`. |
| Retry in Kind | Two concurrent broker calls yielded one request `3e567cba-93af-4934-80a6-e6623cb48060`, sequence 2, attempt 1, Succeeded/NoChanges. Edge cancellation sent zero commands. Confirmation created `eaddc5d6-a148-4fba-85f0-3f8d40c0ee52`, ManualRetry/RunSucceeded. The original RunRequest stayed Failed. Both old execution UIDs were refused. |
| Fleet, CLI, API and identity | Two isolated Kind contexts. State, reason and drift matched for two baseline rows and seven mixed-version rows. Swapped token, RBAC, scope denial, partial failure and recovery passed. Both retry UIDs, sequence, closure, eligibility and reason matched after completion. CLI status omits attempt, checked separately on Kubernetes and portal records. See [ROADMAP](../ROADMAP.md). |
| Approval | v0.5.0 Reject and Approve each Delivered to a separate synthetic review-only workflow. Both blocked without claim or apply. Unauthorized principal, incorrect receipt, incorrect plan and missing required field denied. This establishes technical delivery only. |
| Golden Paths | Edge, real read-only Kind identities, simulated queue and SCM transport. Role separation, cycle rejection, preview digest and four byte-identical YAMLs passed. No direct stack creation. |
| GitHub.com | The registered action read the [pinned lab definition](https://github.com/iacstack/backstage-plugin-iacstack/blob/17c910e52f32ed37af0fad5686e399441350d3ba/blueprints/commerce/v1.yaml) and opened [PR #6](https://github.com/iacstack/backstage-plugin-iacstack/pull/6) against lab-gitops-v1. The retrieved commit `ec92e1c2529c498982fb3ca5373ff79c1bddbc35` had the expected parent and exactly four matching files. Closed without merge, temporary ref removed. No live GitHub Enterprise or GitLab validation. Bitbucket and Azure disabled. |
| Clean Backstage host | Both local 0.1.0 archives installed in a fresh npm project using Node 24, React 18 and the [tested new frontend and backend versions](development-checks.md). The catalog tab and fleet rendered in Edge, both actions registered, missing token failed closed and an unmapped principal got 403. Synthetic auth, auditor and task services. |

## Integrity and deployment decisions

The [workflow](../.github/workflows/release.yml) checks lint, tests, the lockfile dependency audit and the build in a read-only job. The [packaging check](../scripts/release-pack.mjs) compares archive members to the build, including Apache-2.0 LICENSE, NOTICE and the local frontend mark. The tag job verifies the main commit, uploads to a draft and downloads the stored assets for SHA-256 verification before publication. Verify both archives against the attached SHA256SUMS before use.

The dependency audit at the starting revision reported eight moderate findings through PrismJS and uuid. Inspect the exact tag job and the host dependency graph before deployment. The workflow blocks high or critical production findings. Dependencies are installed by the host. The archives do not bundle a runtime, credentials or Kubernetes state.

Retain separate verified identities and least-privilege grants. Require protected Git branches, independent review, complete diff and collision validation at merge time, a trusted task queue, a production audit sink and runner-side sanitization. Validate the human approval journey and real IdP in the target organization before enabling decisions. No cloud, corporate IdP, real human decision or other product release is covered by this qualification.
