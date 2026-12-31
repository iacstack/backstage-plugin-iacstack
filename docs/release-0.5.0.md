# IaC Stack for Backstage 0.5.0 · Candidate notes

**Unreleased.** These notes describe the [development candidate](https://github.com/iacstack/backstage-plugin-iacstack/pull/20). Keep production writes disabled. Use the [0.4.0 notes](release-0.4.0.md) for the published version.

[Português (Brasil)](pt-BR.md) · [Squad walkthrough](backstage-050.md#request-and-track) · [Platform checklist](backstage-050.md#platform-checklist) · [Upgrade and recovery](requests.md#host-migration)

## Changes since 0.4

| Area | What changes for an existing installation |
| --- | --- |
| Requests | 0.4 introduced My Requests and delivery receipts. In 0.5 a tracked confirmation registers the request and reserves names and paths before dispatch. A lost response can be investigated by request ID. Existing task-only flows keep their original history. |
| Access | Tracked requesters can start in My Requests without fleet access. Check current group membership and Catalog UID. A shared request does not grant the author's task permissions. The host supplies page and task routes. |
| Git | Choose a GitHub or GitLab recipe with optional modules, or reuse an authorized Scaffolder template per destination. Keep existing registered readers for their original proofs. A workflow declaration and an independent repository check have different meanings. |
| Progress | The portal distinguishes receipt time, Git review, merge, sync and per-resource Controller evidence. Optional signals can be absent. Each plan decision still needs its own authority and current evidence. |
| Runtime | Check the [version, engine and deployment pins](controller-profiles.md) separately. Direct creation remains restricted to approved exclusive destinations. An existing Golden Path does not turn into a Composition on upgrade. |

## Evidence and gaps

| Area | Observed | Still open |
| --- | --- | --- |
| Template dispatch | A real Scaffolder ran with simulated SCM services. | Real GitHub, GitLab or organization workflows, their controls, human review, merge and live CD. The Gitea example illustrates a contract. |
| Journal | Local SQLite and PostgreSQL checks. Old processes could still open the upgraded database with migrations disabled. | Restore, isolation and cutover on the target host. Stop **every old writer** before migration. |
| Delivery | Six direct paths were exercised on earlier revisions. | Those results do not validate this candidate. A current Kind run is outstanding. All 12 remote paths lack evidence. |
| Controller 0.9 | A separate, partial Composition exercise used envtest. | End-to-end integration in the target cluster and support for 0.9. Keep the [isolated profile](controller-profiles.md#isolated-linux-lab) out of normal installations. |
| Backstage host | Local fixtures exercise the portal. | A clean official host, compatible patched Router peers, security review and human acceptance. **No Router waiver applies.** |

Use the [host compatibility matrix](backstage-050.md#host-navigation-and-compatibility) and [qualification runbook](qualification-runbook.md) before considering rollout. No real provider, deployment or release artifact is certified by these checks.
