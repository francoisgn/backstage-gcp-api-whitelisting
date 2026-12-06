# Lot plan

The plan: scope, dependencies, model tier and priority of each lot. One lot = one PR (or one series of commits on
the session branch while PRs are not authorised). This file changes only when the plan changes, **never to record
progress**: progress lives in the issues and in the README progress block (`.harness/docs/METHODOLOGY.md` §5).
Decisions behind the plan: [`docs/adr/`](adr/README.md). Intent: [the spec](spec/gcp-api-allowlist-spec.md) §7.

**Reading the table.** Difficulty is the model tier of the author (`.harness/docs/ORCHESTRATION.md` §2); the reviewer
is always another model. ★ marks the critical path.

## Milestones

| Lot | Milestone (spec §7) | Outcome | Depends on |
|---|---|---|---|
| LOT-001 ★ | M1 Backend core | Catalog contract, loader and validator; Service Usage live reader; PostgreSQL schema; gcp-core scoping; GitOps patchers (`tfvars-list`, `yaml-list`, `json-list`); ITSM hook integration; pure engines (merge, drift, batch diff) | gcp-core M1 (contracts and simulators) for the wiring tasks only |
| LOT-002 ★ | M2 Self-service UI | Project selector, categorised switchboard, batch diff review, GitOps MR/PR creation and status tracker, restricted-API request flow | LOT-001 |
| LOT-003 | M3 Admin governance UI | Exception approval queue, scheduled drift scan and remediation MR generator, catalog sync status, audit log | LOT-001 (LOT-002 for shared components) |
| LOT-004 | M4 BI, exports, release readiness | KPI tiles and charts, CSV exports, OpenAPI spec, PostgreSQL end-to-end tests, Apache-2.0 documentation complete | LOT-002, LOT-003 |

## LOT-001 tasks

Pure engines first (no gcp-core needed), wiring after (needs the gcp-core contracts, pinned commit, D5):

| Task | Difficulty | Needs gcp-core |
|---|---|---|
| Catalog contract: Zod schema, generated JSON Schema, examples, conformance tests | medium | no |
| Catalog loader and validator, last-known-good on invalid | easy | no |
| Merge engine (live × catalog × exceptions × pending) and drift classifier | medium | no |
| Toggle batch diff and dependency warnings | easy | no |
| GitOps patchers `tfvars-list`, `yaml-list`, `json-list` with golden files; extension point | medium | no |
| PostgreSQL schema (Knex migrations) and stores, tested on PostgreSQL 16 | medium | no |
| Permissions and REST v1 skeleton (Zod payloads, errors) | medium | partly (project resolver) |
| Service Usage live reader and project scoping through gcp-core | easy | yes |
| Change requests: GitOps MR/PR, ITSM record, `shadowWrite()`, audit | medium | yes |
| Catalog sync job (git or local), scheduler, advisory lock | medium | yes |
