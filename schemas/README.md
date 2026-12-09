# Schemas

Public contract of the plugin for adopters (JSON Schema draft 2020-12), generated from the Zod contracts of
`plugins/gcp-api-allowlist-common/src/contracts/` by `yarn schemas:generate`; `yarn check:generated` fails when a
committed file is stale. Changes are backward compatible (ADR 0004).

| File | What it validates |
|---|---|
| [`api-allowlist-catalog.schema.json`](api-allowlist-catalog.schema.json) | The allowlist catalog YAML in your Git repository |

`examples/valid/` and `examples/invalid/` are judged by both the JSON Schema and the Zod contract
(`conformance.test.ts`); each invalid file names, on its first line, the path both must report.
