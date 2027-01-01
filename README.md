# IaC Stack for Backstage

**[v0.5.0 beta](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.5.0)** · [Install the matching packages](docs/install.md#install-the-github-archives) · [Local quickstart and host migration](docs/backstage-050.md) · [Guia em português](docs/pt-BR.md) · [Controller profiles and limits](docs/controller-profiles.md)

Recommended for evaluation in an isolated Backstage host. This is a beta, not a production recommendation. [What was tested](docs/release-0.5.0.md#validation-scope).

**0.4.0** · [My Requests and installation](docs/release-0.4.0.md) · [Host setup, reviewed catalogs, proposal status and compatibility limits](docs/design/backstage-0.4.0.md).

Version 0.3.0 introduced an English and Brazilian Portuguese language selector, visual Golden Path dependencies and [offering-defined choices](docs/catalog.md#portal-language-and-single-choice-inputs). [Guia em português](docs/pt-BR.md).

**v0.3.0** · [Release notes and validation scope](docs/release-0.3.0.md) · [Compose VPC → EC2 → Ansible with Controller 0.8.5](docs/golden-path-085.md). The [sample catalog](examples/golden-path-085/app-config.yaml) uses illustrative pins.

[Preview the three manifests offline](docs/media/v030/Golden-Path.html) · Download the HTML and open it locally. The example uses simulated data and makes no requests.

![Golden Path Studio connecting VPC outputs to EC2 inputs](docs/media/v030/builder.png)

[Central Git catalogs](docs/central-catalog.md) let designers work without Kubernetes access. Squads choose a deployment destination at request time. See the [permission-scoped areas](docs/areas.md) and [migration guide](docs/central-catalog.md#migration).

[Installation](docs/install.md) · [Português](docs/pt-BR.md) · [Offering catalog](docs/catalog.md) · [Qualification](docs/release-0.2.0.md) · [Roadmap](ROADMAP.md) · [Architecture](docs/architecture.md) · [CI/CD and qualification](docs/ci-cd.md) · [ADRs](docs/adr/README.md)

**v0.2.0 requires [IaC Stack Controller v0.6.0](https://github.com/iacstack/iac-stack-controller/releases/tag/v0.6.0).** Use the [exact controller image](docs/install.md#controller-and-runner) and verify [qualification and distribution status](docs/release-0.2.0.md) before deploying. The [v0.1.0 release](docs/release-0.1.0.md) remains separate.

Open **IaC Stack** in Backstage or **Infrastructure** on a Catalog entity. My Squad uses authenticated group membership to narrow the authorized fleet. View cluster and namespace health, inspect dependency blocks and review retained execution evidence.

![Backstage and IaC Stack in a local Kind laboratory](docs/media/v02/fleet.png)

## Request infrastructure

1. The platform registers approved modules, workflows and versions. A designer selects offerings, configures dependencies and exposes a small form. **Preview as squad** renders manifests without submitting a task.
2. Submit a new offering or Golden Path to Git review. Publish the reviewed commit and content digest in the platform registry.
3. The squad chooses an explicit version and reviews every generated YAML. The trusted Scaffolder action proposes the changes on a dedicated branch. Git approval, synchronization and reconciliation remain separate.
4. Follow Requests, Governance and History. A managed approval requires the exact reviewed plan and an authorized reviewer. Automatic retries and execution policy remain with the controller.

[Versioned catalog](docs/catalog.md) · [SCM integration](docs/scm.md) · [Runtime and retry](docs/retry.md) · [Earlier templates](docs/golden-paths.md)

## Compatibility

Use Backstage's new frontend and backend systems. The broker uses Kubernetes APIs under the mapped user, separate Backstage permissions and target grants. A deployment mismatch, absent capability or unauthorized evidence fails closed. Grafana, Policy Gate and Argo CD are optional. For native Argo and Tekton evidence limits, see the [runtime matrix](docs/design/catalog-v1alpha3.md).

Use Node 24.15 or later in the 24.x line. Run `npm ci --ignore-scripts`, `npm run build`, `npm test`, `npm run lint` and `npm pack --workspaces`. The lab is separate from installation. See [security and permissions](docs/install.md#authorization) before configuring a target.

[Apache-2.0](LICENSE) · [IaC Stack documentation](https://iacstack.io/)
