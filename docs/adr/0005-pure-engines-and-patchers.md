# 0005 — Pure engines and deterministic GitOps patchers

**Status:** Accepted — 2026-12-06 (operator, spec §4–§5)

## Context

The decisions that matter (is this API allowed here, is this project compliant, what exactly changes in the IaC
file) must be testable without GCP, Git or a database, and identical on every run: a merge request generated twice
for the same input must be byte for byte the same (spec §5.1, "deterministic updated file content").

## Decision

Pure functions in `-common` (no I/O, no clock unless passed, no Backstage import):

- `parseCatalog` / `loadCatalog`: YAML text → validated catalog or issues; `loadCatalog` keeps the last known good
  catalog when the new text is invalid and returns the issues for the admin alert (spec §4.1).
- `mergeProjectApis`: live enabled services × catalog × active exceptions × pending changes → one row per service
  with tier, state (`ENABLED`, `DISABLED`, `PENDING_ENABLE`, `PENDING_DISABLE`), the switch the UI may offer and the
  drift kind if any.
- `classifyDrift`: enabled services × catalog × exceptions × ignore list → `FORBIDDEN_ENABLED` (critical),
  `UNAPPROVED_RESTRICTED` (warning), `UNCATALOGED_ENABLED` (info).
- `diffToggleBatch`: staged toggles × current state × catalog → the batch (`+n / -m`), refusals per rule (tier,
  environment, already in that state) and dependency / impact warnings.

Patchers in `-node`, behind the `GcpApiGitOpsPatcher` contract of spec §5.1 and its extension point:

- `tfvars-list`: rewrites one list variable of a `.tfvars` file; the rest of the file, comments included, is kept
  byte for byte; the list is written sorted, de-duplicated, one item per line.
- `yaml-list`: rewrites a sequence at a dotted key path through the `yaml` document model, keeping comments.
- `json-list`: rewrites an array at a dotted path, two-space indentation, trailing newline.
- Each patcher is tested with golden files (input, change, expected output) and an idempotence test.

## Consequences

- The backend composes engines with gcp-core services; its own tests cover wiring, permissions and persistence.
- The spec names the JSON patcher's path a "JSONPath"; only a dotted path of object keys is supported, which is
  the subset the spec's examples need. A full JSONPath is an upstream request if an adopter needs it.
