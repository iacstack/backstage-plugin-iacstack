# Fleet and Golden Path presentation checks

This frontend change follows [fb87653](https://github.com/iacstack/backstage-plugin-iacstack/commit/fb876533b8b7be189fd08666fc4e7137b22e533e). The [earlier Kind and SCM matrix](scm-verification.md) remains a separate record. No controller, backend, CLI, access policy or CRD changes were required.

| Check | How to verify | Browser evidence |
| --- | --- | --- |
| Drift applicability | Current OnDemand rows with recognized state and no drift signal show N/A. A missing generation, unknown state or Continuous row without a signal stays Unknown. Detected, Stale and Not reported pass through. Only Detected contributes to the drift total. Filtering uses the visible labels. | [Fleet](media/ux/fleet.png) shows two N/A, four Unknown and one Detected. The OnDemand maintenance row lacks generation evidence. |
| English dates | The portal formats timestamps in English using a 24-hour clock and the viewer's time zone. The browser test sets pt-BR and America/Sao_Paulo. The observed instant 17:05:38 UTC renders as Sep 8, 14:05:38. Invalid or absent times render as an em dash. | [Fleet header and last check](media/ux/fleet.png) |
| Author and requester | Preview files opens the review. Regenerate preview replaces that control until submission. Editing and reverting require a fresh preview. Verify the correct heading for the role. | [Blueprint](media/ux/design.png) · [Four manifests](media/ux/preview.png) |
| Submission | Cancellation sends no task. Confirmation sends one request with the preview digest. The acknowledgement links to the task and hides submit and regenerate for that payload. Git review is still required. | [Simulated acknowledgement](media/ux/result.png) |

**Scope.** The unedited Edge captures use the compiled Backstage page at `/iacstack`, deterministic sample rows parsed by the existing backend contract and the repository's Golden Path example. The [test](../lab/ux-browser.ts) checks the four YAMLs byte for byte and recomputes the submitted digest. Sign-in, reads and task delivery use local test data. No new Kubernetes run, Git proposal, human review or publication was performed. Joint revalidation is pending.

**Reproduction.** From a built checkout, use the existing test app and a local Chromium-compatible executable. The focused Node suite passed 16 tests with no failures or skips. Lint, build and the three browser checks passed. The test-only guest refresh 404 is expected in this host.

```sh
npm run lint
npm run build
node --import tsx --test tests/portal.test.ts tests/golden.test.ts tests/contracts.test.ts
UX_LAB=1 CHROME=/path/to/chromium CAPTURE=/path/to/captures npm run demo
```
