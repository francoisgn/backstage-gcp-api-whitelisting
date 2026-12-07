# 0001 — Architecture and package layout: four packages on gcp-core, New Backend System only

**Status:** Accepted — 2026-12-06 (operator, suite decisions D2, D4, D5 of SUITE.md)

## Context

The plugin offers governed, GitOps-driven self-service of Google Cloud APIs (spec §1): a catalog of APIs classified
by tier, a switchboard per project, merge/pull requests to the adopter's IaC repository, exception approvals, drift
monitoring and KPIs. It is one of five plugins of a suite that share a foundation, `gcp-core` (SUITE.md §4): the
project access resolver, the `ServiceUsageClient`, the GitOps provider, the ITSM hook, `shadowWrite()`, the advisory
lock, CSV export and the shared React kit.

Facts (read 2026-12-06):

- Backend plugins and modules are created with `createBackendPlugin` / `createBackendModule`; extension points of a
  plugin are only reachable from modules of that same plugin
  ([Extension points](https://backstage.io/docs/backend-system/architecture/extension-points)).
- Package roles: `frontend-plugin`, `backend-plugin`, `common-library`, `node-library`
  ([Build system](https://backstage.io/docs/tooling/cli/build-system)); recommended names
  `<prefix>-plugin-<pluginId>`, `-backend`, `-common`, `-node`
  ([Package metadata](https://backstage.io/docs/tooling/package-metadata)).
- SUITE.md §2–§3: scope `@gcp-backstage` (G4 of 2026-12-06, formerly `@belayline`), Backstage 1.57.4, New Backend
  System only, new frontend system plus a legacy `createPlugin` export, PostgreSQL 16, Zod on every payload, gcp-core
  consumed as a Yarn git dependency pinned to a commit until npm publication.

## Options

1. **Three packages (frontend, backend, `-common`).** The patcher extension point (spec §5.1) would live in the
   backend package, so a custom patcher module would depend on the whole backend. Rejected.
2. **Four packages: frontend, backend, `-common`, `-node`** (chosen). `-common` holds the contracts and the pure
   engines (also used by the frontend for the diff preview); `-node` holds the patcher contract, its extension point
   and the built-in patchers, so an adopter's module depends on `-node` only.
3. **Own GCP and Git clients in the plugin.** Duplicates gcp-core (SUITE.md §4) and its simulators. Rejected.

## Decision

- Packages: `@gcp-backstage/backstage-plugin-gcp-api-allowlist` (frontend), `-backend`, `-common`, `-node`; plugin id
  `gcp-api-allowlist`, configuration root `gcpApiAllowlist`, permissions `gcp.apiallowlist.*` (operator decision D6).
- Import boundaries are enforced by ESLint (`scripts/eslint-import-boundary.cjs` and each package's `.eslintrc.js`):
  the frontend never imports the backend or `-node`; `-common` imports no Backstage backend or frontend package and
  no Node built-in.
- New Backend System only; REST under `/api/gcp-api-allowlist/v1`, `GET /v1/health` public (SUITE.md §5).
- gcp-core is consumed through its published contracts (`gcp-core-node`, `gcp-core-backend`, `gcp-core-react`) as a
  Yarn git dependency pinned to a commit (D5). Until its M1 is available, the plugin codes against narrow local
  ports (interfaces) with simulated twins, replaced by the gcp-core types when the dependency lands (LOT-001).
- Database: PostgreSQL 16 through `coreServices.database`, Knex migrations run on start; tests run against a real
  PostgreSQL 16. SQLite is not a target.

## Consequences

- Engines (catalog validation, merge, drift, diff, patchers) are pure and unit-tested without Backstage.
- A gcp-core contract change is a normal PR that bumps the pinned commit.
- Open question: whether the frontend needs a `-react` package for other plugins to embed the switchboard; not
  until a consumer asks (upstream issue first).
