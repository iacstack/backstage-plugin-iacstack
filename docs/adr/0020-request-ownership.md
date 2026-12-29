# ADR 0020 · Separate request ownership from current permissions

Accepted · 2026-12-29 · [0.4.0 implementation contract](../requests.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/942afbc49fb5b2e0dee71561ea6e1732fb1da74f/ROADMAP.md)

## Context

A task log contains personal data. An ownership filter in a browser cannot authorize access to it.

## Decision

Bind the requester, tenant, exact grant, group UID and destination at confirmation. Check current rights before every read including counts. Use a single selected grant. Keep Change Review separate with a named reviewer and individually mapped identity.

## Consequences and verification

Catalog outages and group recreation can suspend access. Verify revocation and distinct identities across requests, task evidence, decisions and links in K02, K04 and I01–I04.

Related decisions · [0003](0003-identity-operations.md) · [0009](0009-authorized-areas.md) · [0010](0010-independent-catalog.md) · [0014](0014-proposal-observations.md) · [0016](0016-composition-audiences.md)
