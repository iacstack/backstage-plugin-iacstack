# Versioned offerings and Golden Paths

An offering describes something a squad may request. Fleet lists the IaCStacks that already exist. Both individual and composite requests use the same registry, form validation, rendering and trusted Scaffolder proposal.

For v0.2.6 start with [central catalogs](central-catalog.md) and the [example overlay](../examples/central-catalog.yaml). The following destination-specific configuration is retained for migration. The file layout and independent pin verification apply to both.

## Register a destination

1. Complete [installation and RBAC](install.md#authorization). Register [iacstack-golden](../examples/golden.yaml) as a protected Catalog Template. Keep template ownership, Scaffolder task reads, action permissions and the [SCM integration](scm.md) under platform control. A squad cannot supply action IDs, credentials, Git URLs, branches or path strings.
2. Set the destination's `catalog.owner`, `repository`, `branch`, `provider`, `host` and `module`. Use a canonical HTTPS module repository approved for that host. Bind each module directory, 40-character commit, workflow alias, optional engine identifier (v0.2.5) and display release as a single reviewed tuple in `catalog.registry.bindings`. The platform is responsible for verifying that the alias actually runs the reviewed code. Changes to bindings must retain prior versions while those pins remain selectable.
3. Start with `entries: []` and the approved bindings. Store definitions at the root of the GitOps repository under `offerings/<id>/vN.yaml` and `blueprints/<id>/vN.yaml`. The portable [example registry](../examples/catalog/registry.yaml) is the value of **catalog.registry** in the backend overlay. It is a trusted deployment input. Never populate it by crawling untrusted Git branches.
4. After independent review and merge, register the actual merged commit and lower-case SHA-256 of each file's exact bytes. Use `git show "$COMMIT:offerings/ec2-linux/v1.yaml" | sha256sum` in a shell with pipefail. Verify metadata, flags, and the complete `requires` list against the approved documents. For a new Golden Path, publish its child offerings first. Restart the host with the reviewed registry. A PR or task alone cannot publish a version.
5. Grant the designer `fleet, design` and the requester `fleet, consume` separately, plus the corresponding Backstage permissions and namespace reads. Use the per-grant `catalogVersions` list below to restrict results further. An empty list exposes nothing. Omitting it authorizes all registered definitions for that destination and role. Permission to see a Golden Path requires access to every exact offering it uses.

```yaml
catalogVersions:
  - Offering/ec2-linux/v1
  - Offering/security-agents/v1
  - Offering/nginx/v1
  - GoldenPath/linux-web-server/v1
```

[Generate the examples](../examples/catalog/generate.mjs) with `node examples/catalog/generate.mjs` in a disposable checkout. It rewrites the example files. The example repository and repeated a/b commits are placeholders. Replace module pins before computing definition hashes. Recompute child hashes before pinning the Golden Path. A tag is for display only. Never repoint a published ID and version.

## Design and review

In v0.2.5 use **Golden Path Studio** for design or **Infrastructure Catalog** for requests. See the [new offering walkthrough](areas.md#register-a-new-product-without-changing-plugin-code). In v0.2.0 open **IaC Stack → Golden Paths**. Search by name, ID or description and narrow by technology, category, domain, owner, tag and version. Search filters authorized metadata before computing totals, sorting and paging. The registry accepts 5,000 entries, returns 12 per page and lists up to 48 values per facet. Open an item to fetch the approved schema. Select multiple offerings to build a graph. Each node has a distinct name and explicit same-namespace dependencies. Duplicate identities, invalid references and cycles fail validation.

[Linux Web Server](../examples/catalog/blueprints/linux-web-server/v1.yaml) combines [OpenTofu](../examples/catalog/offerings/ec2-linux/v1.yaml) with two distinct Ansible schemas for [agents](../examples/catalog/offerings/security-agents/v1.yaml) and [NGINX](../examples/catalog/offerings/nginx/v1.yaml). The compute disk is fixed. A single hostname feeds compute and NGINX. The squad can choose the permitted instance type and port. Change the source by registering a new offering version, then explicitly select it in a new blueprint version.

Use **New version** on the exact version. The original pin remains part of the comparison. **Preview as squad** presents the same controlled form and backend renderer for a draft. It runs with design access and returns simulated files only. It cannot impersonate a user, test another user's permissions or submit a task. Close simulation and select **Preview files**. Compare changed lines and read the complete old and proposed YAML. **Submit for review** proposes a new file and leaves the original intact.

For a request, select one authorized offering or Golden Path. Review each `infra/<cluster>/<namespace>/<name>.yaml`. A newer-version badge is scoped to visible registrations. The publication's deprecation flag can be unknown. Neither badge changes selection. Removing the pin from the grant revokes selection. An older pin remains valid until policy changes.

## Portal language and single-choice inputs

Select **English** or **Português (BR)** in the IaC Stack header. The plugin starts in the host page language, using the browser locale when the page has no language and English for unsupported languages. An explicit preference is stored under `iacstack.language` in local browser storage when available. Changing language keeps the current form and review intact. Names, descriptions, choices, workflow evidence, Git paths and YAML from the platform retain their original content.

In **Golden Path Studio**, create an offering or open a new version. Under **Inputs**, add a string, integer or boolean field, open its row and check **Limit to a list of choices**. Enter distinct comma-separated values and select an optional **Default value**. Check **Required** and leave the default unset to require an explicit selection. The squad sees a single selection control. The following is an offering schema fragment.

```yaml
schema:
  type: object
  additionalProperties: false
  required: [tier]
  properties:
    tier:
      type: string
      title: Service tier
      enum: [T1, T2, T3, T4]
      default: T2
```

A selection of `T4` produces `spec.inputs.tier: "T4"`. The module owns the meaning of that value. The backend checks the original type, list membership, limits and default on the reviewed version. Keep `expose: true` on the corresponding Golden Path input (**Squad chooses**) for the same selector. A shared field may narrow the list to compatible options. A fixed binding removes that question from the request. Operational overrides are a separate permission for individual runs. Leave them disabled for ordinary catalog choices.

See the [offering editor in Portuguese](media/v030/choices-pt.png) and [request form in English](media/v030/form-en.png) from the local browser fixture. The catalog author supplied the Portuguese field title in both views.

**Infrastructure Catalog** groups the current page by Golden Paths and offerings. When an offering requires an input that only another stack can supply, selecting it opens the authorized paths that reference that exact version. The optional `uses` search parameter takes an offering digest and filters visible Golden Paths. Schemas are still read on selection. During review, expand a YAML file to inspect it. Editing the request invalidates the previous preview. Submission still opens a reviewed Git proposal through Scaffolder.

## Form contract

The restricted schema follows [Backstage Software Template conventions](https://backstage.io/docs/features/software-templates/writing-templates/). A controlled field renderer supports the subset below. The trusted [custom action](https://backstage.io/docs/features/software-templates/writing-custom-actions/) rechecks the initiator, scope, current Git base and review stamp. No executable UI extensions or templating directives are accepted in offering definitions.

- Use an object with `properties`, `required` and `additionalProperties: false`. Allow up to 32 fields and 32 distinct enum values per field, with optional title, description and default. Types are string, safe integer with optional minimum/maximum, or boolean. Extra keywords, nested objects, expressions, arbitrary YAML tags and duplicate keys are rejected.
- Strings use the bounded literal alphabet in [offering.ts](../plugins/backend/src/offering.ts), up to 128 characters. Patterns require anchors, use RE2JS, and allow at most 96 characters. Groups, alternation, counted repetitions and backreferences are excluded. Schema authors must limit text to public configuration. The plugin cannot identify every possible secret typed into a text field.
- Choose exactly one binding per node input. Use `fixed`, `expose: true`, `shared`, `context` or `useDefault: true`. Shared fields must be compatible with every target. Instance identity is separate. In v0.2.6 the renderer emits only declared fields. Context bindings are explicit. A supplied false or zero is distinct from omission. The server fills validated defaults, omits absent optional values and emits `spec.inputs` as strings. Limits include 12 nodes, 256 supplied values, 32 KiB per rendered file and a 49,152-character Scaffolder payload.
- Use an opaque `_ref` field with an enum of approved identifiers and an exact `registry.secretRefs` grant per offering, version, workflow and field. Only the runner may resolve a reference. Keep secrets out of values, Git, task records and output. For public, non-secret values in the native catalog see [composition for Controller 0.8.5](golden-path-085.md).

Search and details use the authenticated `/api/iacstack/v1/catalog/<cluster>/<namespace>/search` and `details` endpoints. Only designers can list `bindings`. JSON POST requests to `/api/iacstack/v1/catalog/simulate` or `preview` require `X-Iacstack-Action: confirm`. Preview binds the actor, target, inputs, pins, base revision and files. Editing invalidates it. The Scaffolder task passes the payload and stamp to `iacstack:golden`. Recomputed bytes must match. A changed base requires fresh review. Git branch protection and independent merge-time verification remain mandatory.

## Migration

Keep [earlier template and Golden Path mappings](golden-paths.md) in the destination during host upgrade. Verify existing files using the previous approved source revision, aliases and field choices. Legacy definitions stay on their own renderer. To migrate, register equivalent reviewed sources and field schemas, create a new versioned definition, simulate it and compare all manifests against the earlier output, including naming, inputs and dependencies. Review differences and publish through Git. The portal does not auto-convert an old definition, upgrade an installed instance or modify a live stack.

[Catalog](media/v02/catalog.png) · [Designer](media/v02/designer.png) · [Simulation](media/v02/simulation.png) · [Version comparison](media/v02/version.png) · [Request](media/v02/request.png) · [Preview](media/v02/preview.png)
