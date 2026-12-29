# IaC Stack for Backstage v0.4.0

Squads can reopen a request from **My Requests** and follow its delivery, approval and execution history. For a Golden Path, each stack shows its own progress and dependencies. Group history follows current Catalog membership and permissions.

## What changed

- Platform teams can publish reviewed catalog snapshots, configure separate audiences for offerings and Golden Paths, and customize capability labels and appearance.
- GitOps remains the default. The portal can show independently verified GitHub proposal status. An explicitly authorized destination can instead submit a create-only Kubernetes intent.
- The request journal uses the host's Backstage DatabaseService. It records receipts and ownership without storing plans, inputs or credentials.

## Install or upgrade

Download both 0.4.0 archives and SHA256SUMS from this release. Verify them together, then install the frontend archive in the app workspace and the backend archive in the backend workspace. Register the frontend once and include both the backend and its Scaffolder module. Keep Auth, Catalog, Scaffolder and permission policies enabled.

Back up the database before enabling the journal. Use a stable tenant and start with writes disabled. Apply the migration, verify group membership and review each destination before enabling submissions. See the [installation guide](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.4.0/docs/install.md) and [My Requests migration](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.4.0/docs/requests.md).

## Validation scope

Local testing covered PostgreSQL and SQLite, browser requests, Tekton approval and execution, and Argo direct execution. Controller 0.8.5 is the native baseline. The pinned 0.8.7 development build is experimental. Validate your host's router dependencies, SCM integration and Argo artifact access before rollout.
