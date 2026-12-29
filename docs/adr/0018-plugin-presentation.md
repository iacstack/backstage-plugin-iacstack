# ADR 0018 · Scope language, vocabulary and appearance to the plugin

Accepted · 2026-12-29 · Design decision for [0.4.0](../design/backstage-0.4.0.md) · [Roadmap PR 17](https://github.com/iacstack/backstage-plugin-iacstack/pull/17)

## Context and alternatives

Organizations use different labels. Renaming stored entities breaks references and global styling affects unrelated host pages.

## Decision

Extend the intent of 0013 with local preferences, host APIs, validated display names and shared scoped tokens. Keep host navigation independent and preserve literal choices and technical identifiers.

## Consequences and validation

Test the four appearances in both languages, narrow layouts, keyboard focus, reset, draft persistence and unchanged generated files. The plugin cannot change authorization or global theme through these controls.

Related records · [0001](0001-backstage-client-boundary.md) · [0009](0009-authorized-areas.md) · [0013](0013-portal-presentation.md)
