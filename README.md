# IaC Stack for Backstage

Request infrastructure from an approved catalog and follow each resource in Backstage. Platform teams define what a squad can request and where it goes. The Controller runs the infrastructure work.

**[Português (Brasil)](docs/pt-BR.md)** · [0.5.0 changes and evidence](docs/release-0.5.0.md) · [Published 0.4.0 installation](docs/install.md)

**0.5.0 is a development candidate.** Since 0.4, tracked requests reserve names and paths before dispatch. The platform can reuse an authorized template and the squad can see which source confirmed creation. No production frontend host is qualified. The [Router compatibility and security issue](docs/backstage-050.md#dependency-and-acceptance-limits) still blocks rollout. The 0.4 exception does not apply.

## Request infrastructure

1. Open **IaC Stack → Infrastructure Catalog**. Choose an offering or Golden Path, its version, owner and destination. Enter the requested values.
2. Select **Preview files**. Check the destination, names, paths and YAML. For Git, select **Submit for review** and **Confirm submission** once.
3. Open **My Requests** and keep the request ID. A receipt identifies who confirmed creation of the PR or MR. A link appears when validated. If the task finishes without confirmation, ask the platform team to check the original task. Do not resubmit.
4. Follow [review, delivery and Controller progress](docs/backstage-050.md#request-and-track) separately. A plan that needs approval goes to an independent reviewer in **Change Review**.

## Set up a destination

Use Backstage's new frontend and backend systems. Start with the [platform checklist](docs/backstage-050.md#platform-checklist) and [configuration example](examples/authorized-flow.yaml). For each tracked Git destination choose one of two modes. The squad uses the same form in both.

| Mode | How a review is created | What the receipt establishes |
| --- | --- | --- |
| [Repository integration](docs/scm.md#migrating-a-host-to-050) | Use the GitHub PR or GitLab MR recipe with the host's optional modules. | An independent repository read verified the proposal. |
| [Authorized Scaffolder template](docs/scaffolder-flows.md) | Reuse a protected host workflow, including one for GitHub, GitLab or a compatible Gitea installation. | The workflow explicitly reported creation. Remote contents require separate verification. |

For a 0.4 upgrade, [stop all old writers before migration](docs/requests.md#host-migration), even with migrations disabled. Keep the journal and reconcile outstanding requests before reopening. For a local walkthrough see the [development quickstart](docs/backstage-050.md#try-the-portal-locally).

## Explore the plugin

- **Design** · Use [Golden Path Studio](docs/catalog.md) to connect offerings, expose inputs and simulate a request. Submit the definition for review and register its immutable version in a [central catalog](docs/central-catalog.md).
- **Operate** · Open **Infrastructure** on a Catalog entity or use the authorized fleet view. Check [Controller profiles](docs/controller-profiles.md), [execution evidence and retry](docs/retry.md). Operational access requires separate permissions.
- **Develop** · See [architecture](docs/architecture.md), [security and permissions](docs/install.md#authorization), [CI/CD](docs/ci-cd.md), [qualification](docs/qualification-runbook.md), [ADRs](docs/adr/README.md) and [roadmap](ROADMAP.md).

## Earlier versions

- [0.4.0 requests](docs/release-0.4.0.md) · [Host setup and reviewed catalogs](docs/design/backstage-0.4.0.md)
- [0.3.0](docs/release-0.3.0.md) · [Language and offering-defined choices](docs/catalog.md#portal-language-and-single-choice-inputs)
- [0.2.0](docs/release-0.2.0.md) requires [Controller 0.6.0](docs/install.md#controller-and-runner) · [Legacy areas](docs/areas.md) · [Kind fleet screenshot](docs/media/v02/fleet.png)
- [0.1.0](docs/release-0.1.0.md) · [Earlier templates](docs/golden-paths.md)

The [0.3 Golden Path walkthrough](docs/golden-path-085.md) uses [illustrative pins](examples/golden-path-085/app-config.yaml). Download the [offline preview](docs/media/v030/Golden-Path.html) to inspect three simulated manifests.

![Golden Path Studio in 0.3 connecting VPC outputs to EC2 inputs](docs/media/v030/builder.png)

[Apache-2.0](LICENSE) · [IaC Stack documentation](https://iacstack.io/)
