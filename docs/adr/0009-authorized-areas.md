# ADR 0009 — Four authorized Backstage areas

Status — Proposed. The maintainer approved development scope (G1) on 2026-12-25. Release qualification and G2 are separate.

## Decision

Keep one native Backstage page and its entity extension. Use a URL query selector below the host-mounted page so a host can move the plugin without changing links. Show Operations, Golden Path Studio, Infrastructure Catalog and Change Review from server decisions. Use the existing fleet read for scope and health. The broker narrows the list before returning area data. No area name, ownership relation or client claim grants a verb.

The decision queue projects pending targets. Opening a plan and submitting a decision still verify fresh evidence and RBAC using the existing command path. Keep the catalog registry and Scaffolder action authoritative for publication. An optional explicit engine on a reviewed binding preserves prior definitions and is validated with the whole tuple. It cannot change an execution command.

## Alternatives and validation

Separate plugin registrations would duplicate host setup and expose unguarded menu items. A second queue store would need its own synchronization and retention. Check direct URLs and direct API denial, four lab identities, partial reads, pending plan integrity and a new offering through reviewed Git pins. [Authorization](0003-identity-operations.md) and [versioning](0005-versioned-offerings.md) continue to apply.
