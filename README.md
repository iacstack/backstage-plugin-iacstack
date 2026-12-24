# IaC Stack for Backstage

An optional [Backstage](https://backstage.io/) plugin for IaC Stack Controller, focused on infrastructure self-service and governed operations.

**Status: planned / pre-implementation.** This repository has been initialized for development. The plugin is not yet available on NPM or listed in the Backstage plugin directory.

## Planned scope

- Infrastructure catalog and self-service through Backstage Software Templates and GitOps.
- Fleet and stack detail views, drift, failures, approvals, execution history, steps and authorized evidence.
- Interactive dependency topology derived from the IaCStack API.
- Explicitly authorized reconciliation, OnDemand requests, supported retries and human approval workflows.

The plugin will be installed into an existing Backstage application and use the Kubernetes API to connect to clusters running IaC Stack Controller. No additional controller API or mandatory portal dependency is planned. GitOps remains the source of truth for durable intent.

## Design and documentation

- [RFC-004 — Backstage integration](https://github.com/iacstack/iac-stack-controller/blob/main/docs/design/rfc-004-backstage-integration.md)
- [IaC Stack Controller](https://github.com/iacstack/iac-stack-controller) · [Documentation](https://iacstack.io)
- [IaC Policy Gate](https://policygate.iacstack.io)

Installation, package names, compatibility and published examples will be provided after implementation and qualification.

## License

[Apache License 2.0](LICENSE).
