# ADR 0010 — Independent Git catalogs and a typed input boundary

Proposed, 2026-12-25. The maintainer authorized this development scope at G1. This decision extends [0005](0005-versioned-offerings.md) and [0009](0009-authorized-areas.md). It does not authorize publication.

## Problem

The current author must select a working Kubernetes scope. A single Git repository holds both definitions and deployment proposals. Generated module inputs contain fields the engineer never declared. Copying a registry across namespaces multiplies pins and mixes read access with deployment rights.

## Decision

Register catalogs independently with a trusted source repository, immutable pins, execution bindings, named GitOps destinations and explicit grants. Resolve canonical host users and group membership with the Permission Framework at HTTP and task time. Grant one consistent author or requester identity. Keep Kubernetes access and controller evidence checks in the operational broker. Never convert catalog access to a Kubernetes credential. Retain the scope-bound configuration as a separate migration path.

Use the same bounded form, graph, resolver and verified Scaffolder publication path. Resolve backend context only through explicit bindings. Use limited placeholders for resource identity. Keep typed scalar values through validation. An isolated wire encoder emits only the current string map. No dynamic outputs or native collection support. Existing immutable pins stay readable. Implicit input injection ends for versioned offerings, so audit consumers before migration.

## Alternatives and validation

A shared service account would weaken attribution. Discovering inputs from source code would require engine-specific interpretation. A second database would weaken Git review. Test authoring without a cluster, multiple destinations from one pin, role separation, context forgery, collisions, preview integrity, strict wire serialization and browser workflows. Live inventory conflicts in detached Git flows require protected merge checks. Runtime qualification awaits the official controller release.
