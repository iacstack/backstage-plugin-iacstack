# IaC Stack for Backstage

[Installation](docs/install.md) · [Português](docs/pt-BR.md) · [Kind lab](docs/lab.md) · [Evidence](docs/qualification.md) · [Roadmap](ROADMAP.md)

Bring existing IaC Stack environments into Backstage. Request a single service or a four-stack environment through a [reviewed GitHub PR or GitLab MR](docs/scm.md). Follow dependencies, inspect retained workflow records and submit narrowly scoped operations through the Kubernetes API.

**[v0.1.0 · first integration release](docs/release-0.1.0.md)** for evaluation in an existing Backstage app. Install the [two verified GitHub archives](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.1.0) together. The backend package includes the Scaffolder extension. npm and directory publication are deferred. Do not enable decisions in production until your human-review and authorization checks pass.

![Fleet with sample data in the Backstage browser test](docs/media/identity/fleet.png)

[Development checks and current captures](docs/development-checks.md) · [Display rules](docs/ux-verification.md) · [Earlier two-cluster Kind capture](docs/media/scm/01-Frota.png)

## What the portal does

- **Fleet** aggregates the namespaces granted to the authenticated user. Filter by team, cluster, service, environment and operational state. Missing observations, failed connections and stale conditions remain visible.
- **Infrastructure** attaches the same view to a configured Catalog entity. Select an allowed Software Template for a single EC2 request or a Network → EC2 and Database → Ansible blueprint. The Scaffolder action creates a new Git branch and review request. Git review and CD synchronization remain separate.
- **[Golden Paths](docs/golden-paths.md)** lets platform authors compose reusable, versioned blueprints from approved templates. Squads choose a reviewed Git version, fill only exposed fields and preview every IaCStack YAML before submitting a separate GitOps proposal.
- **Stack details** show status, workflow, source when publishable, governance, dependencies, individual requests and available history. Resolve steps and bounded text evidence on demand. Graph edges represent same-namespace `spec.dependsOn` only.
- **Operations** can advance a pre-seeded reconcile slot, create a version-bound individual run, or submit a human decision for a reviewed managed gate. Only the controller and executor progress the operation. Approval does not grant or claim technical authorization.

![Dependencies from a running Kind blueprint](docs/media/topology.png)

## Planned milestones

**v0.2.0** prioritizes search across 300+ authorized, versioned offerings for individual requests and Golden Paths. The design uses a [restricted JSON Schema](ROADMAP.md#parameter-schemas-and-shared-values) with fixed, exposed or shared parameters. Squads enter common values once. The backend validates scope and renders string inputs. This milestone also covers portal UX, compatibility and qualification work in the [roadmap](ROADMAP.md).

**v0.3.0** is reserved for declarative bindings to outputs produced by another stack after apply. Both milestones are plans without release dates. Runtime support depends on verified integration contracts.

## Compatibility

Tested with the [published controller v0.5.0](https://github.com/iacstack/iac-stack-controller/releases/tag/v0.5.0) and matching CRDs and runner CLI. The design follows [RFC-004](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md). Manual retry is unavailable on v0.5.0. The [development-only retry integration](docs/retry.md) uses the controller at `af0d649` with an explicit image pin, user permissions and live discovery. It has no production release mapping. No Workflow mutation, stack spec/status writes, state, Kubernetes credentials in the browser, Grafana or Policy Gate dependency.

Use Node 24.15 or later in the 24.x line. Run `npm ci --ignore-scripts`, `npm run build`, `npm test`, `npm run lint` and `npm pack --workspaces`. The lab is separate from installation. See [security and permissions](docs/install.md#authorization) before configuring a target.

[Apache-2.0](LICENSE) · [IaC Stack documentation](https://iacstack.io/)
