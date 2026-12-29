# ADR 0022 · Verify preloaded catalog artifacts independently of delivery

Accepted · 2026-12-29 · [0.4.0 implementation contract](../requests.md) · [Roadmap](https://github.com/iacstack/backstage-plugin-iacstack/blob/942afbc49fb5b2e0dee71561ea6e1732fb1da74f/ROADMAP.md)

## Context

A lab may have no external SCM credentials. Free-form manifests would lose provenance and input constraints.

## Decision

Extend ADR 0015 with a bounded read-only package. Pin the whole document outside it and verify its files and module attestations. Reuse the existing renderer, audience and destination checks. Keep source and delivery independent.

## Consequences and verification

The platform owns distribution and revocation. Verify changed bytes, expiry and source bindings in A01–A04, B01, C03 and L02. Offline attestations provide no live upstream lookup.

Related decisions · [0005](0005-versioned-offerings.md) · [0010](0010-independent-catalog.md) · [0015](0015-reviewed-catalog-snapshots.md) · [0016](0016-composition-audiences.md) · [0017](0017-native-composition-compatibility.md)
