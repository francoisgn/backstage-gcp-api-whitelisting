# 0004 — The allowlist catalog contract: apiVersion, the `locked` tier, JSON Schema, no alias

**Status:** Accepted — 2026-12-06 (operator, session of 2026-12-06: #29 and #30; `docs/DECISIONS.md` rows
`catalog.tiers` and `catalog.api-version`)

## Context

The catalog is the adopter's public contract with the plugin: a YAML file in their Git repository (spec §4.1). The
spec, received as written on 2026-12-02, has three inconsistencies with the suite decisions or with itself:

1. **Naming.** Operator decision D6 (2026-12-06): "allowlist" everywhere in code, UI and docs. The spec example uses
   `apiVersion: gcp-api-whitelist.backstage.io/v1` and `kind: ApiWhitelistCatalog`.
2. **Tiers.** The tier enum in the example comment is `allowed | restricted | forbidden`, but the same example uses
   `tier: locked` ("Enabled by platform baseline; cannot be disabled via self-service"), and §4.2 describes its
   switch ("Locked ON"). The drift kinds of §4.3 do not mention `locked`.
3. **Schema.** The spec asks for "schema validation" without a published schema.

The domain `backstage.io` belongs to the Backstage project; Kubernetes-style API groups are usually a domain the
author controls. This project controls no domain; the suite's npm scope is `@gcp-backstage` (G4 of 2026-12-06;
`@belayline` before, D4).

## Options

For the apiVersion:

1. `gcp-api-allowlist.backstage.io/v1` — the spec's pattern with D6 applied; reads like a Backstage-owned group.
2. `gcp-api-allowlist.belayline.dev/v1` — consistent with the npm scope, but names a domain nobody owns here.
3. `belayline.io/gcp-api-allowlist/v1` — same issue.
4. `gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1` — the group under the suite's GitHub organisation
   `gcp-backstage-plugins` (a domain its owner controls), and `v1alpha1` while the plugin is pre-alpha (chosen by the
   operator, #30).

For `locked`:

1. Drop it from the example (treat as `allowed`): loses the "cannot be disabled" rule the UI section describes.
2. **Add `locked` as a fourth tier** (chosen): enabled by the platform baseline, shown "Locked ON", never offered to
   disable or enable by self-service; a `locked` API that is enabled is compliant; a `locked` API that is not enabled
   where it applies (its `environments`, if any, list the project's environment) raises the drift finding
   `LOCKED_DISABLED` (warning, operator decision of 2026-12-06, #29), shown as `DISABLED` with a hint.

## Decision

- `apiVersion: gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1`, `kind: ApiAllowlistCatalog` (option 4,
  the operator's choice, #30).
- No alias: the spec draft's whitelist names and the earlier provisional `gcp-api-allowlist.backstage.io/v1` are
  rejected by the schema and the loader, with a message that names the expected value; the plugin then keeps its last
  valid catalog. "whitelist" stays only as a search keyword in the README and the repository topics (D6 as amended).
- Tiers: `allowed | restricted | forbidden | locked`; a fourth drift kind, `LOCKED_DISABLED` (warning), for a
  `locked` API that is not enabled (#29).
- The JSON Schema (draft 2020-12, [specification](https://json-schema.org/draft/2020-12))
  `schemas/api-allowlist-catalog.schema.json` is generated from the Zod contract in `-common` with Zod's
  `toJSONSchema` ([Zod JSON Schema](https://zod.dev/json-schema)) (`yarn schemas:generate`), and `yarn schemas:check` fails when the committed file is stale. Conformance
  tests validate every example under `schemas/examples/` with both the JSON Schema (Ajv) and the Zod contract.
- Rules JSON Schema cannot express (unique `service` entries, `dependencies` naming catalog services) are enforced by
  the loader and listed in the schema description.

## Consequences

- An adopter can validate the catalog in their own CI with any draft 2020-12 validator.
