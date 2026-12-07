# backstage-gcp-api-allowlist

![GCP API allowlist, open-source plug-in for Backstage: GitOps self-service of Google Cloud APIs, with allowed, restricted, forbidden and locked tiers](docs/assets/banner.png)

[![CI](https://github.com/gcp-backstage-plugins/backstage-gcp-api-allowlist/actions/workflows/ci.yml/badge.svg)](https://github.com/gcp-backstage-plugins/backstage-gcp-api-allowlist/actions/workflows/ci.yml)
![Backstage](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fgcp-backstage-plugins%2Fbackstage-gcp-api-allowlist%2Fmaster%2Fbackstage.json&query=%24.version&label=Backstage&color=9BF0E1&logo=backstage&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-plugin_code-3178C6?logo=typescript&logoColor=white)
![Google Cloud](https://img.shields.io/badge/Google_Cloud-Service_Usage-1E8E3E?logo=googlecloud&logoColor=white)
![Status](https://img.shields.io/badge/status-pre--alpha-orange)
![AGENTS.md](https://img.shields.io/badge/AGENTS.md-any_agent-111111)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-brightgreen)](CONTRIBUTING.md)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-francoisgn-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/francoisgn)

> **A Backstage plugin for governed, GitOps-driven self-service of Google Cloud APIs.** Platform and security teams
> keep a catalog of APIs by tier in Git; developers flip approved APIs on and off for their projects; every change is
> a merge request to your infrastructure-as-code, recorded in your ticketing tool.

**TL;DR**: letting developers enable any Google Cloud API is a security and cost risk; asking the platform team for
each one is slow. This plugin sits in between: a declarative **allowlist catalog** (allowed, restricted, forbidden,
locked), a **switchboard** per project scoped by gcp-core, **batch changes applied as GitLab merge requests or
GitHub pull requests** to your Terraform, YAML or JSON, an **exception workflow** for restricted APIs, a **drift
monitor** and **KPIs**. Read-only on Google Cloud, shadow mode by default. Also known as an API whitelist or
whitelisting tool; this project says allowlist. Status: **pre-alpha, LOT-001 in review** (see [Progress](#progress)).

## What it changes, concretely

| Without it | With it |
|---|---|
| Developers open a ticket for every API, or hold `serviceusage.services.enable` and enable anything | A **switchboard** offers only the APIs the catalog allows, per project and environment |
| Which APIs are approved lives in a wiki page nobody reads | A **catalog in Git** (`kind: ApiAllowlistCatalog`, `schemas/api-allowlist-catalog.schema.json`), validated in CI, reviewed like code |
| API changes are ClickOps, invisible to the IaC | Each change is a **merge or pull request** that patches only the list in your IaC file |
| Restricted APIs (AI, GPU, data egress) need e-mails and spreadsheets | An **exception queue** with justification, approval, expiry and audit |
| Nobody knows which projects run forbidden or uncataloged APIs | A scheduled **drift scan**: forbidden enabled, restricted without exception, locked disabled, uncataloged |
| Compliance and adoption are guessed | **KPIs and CSV exports**: compliance rate, top APIs, lead time to apply |

**Change history statuses.** `MR_OPEN` (or `PIPELINE_RUNNING`) while the merge or pull request is open; `REJECTED`
when it was closed without merge; `MERGED` once merged, while the project's live state does not show the batch yet;
`APPLIED` when the live Service Usage state of the project shows every API of the batch (observed, never inferred
from a pipeline: the pipeline the forge reports is the one before the merge). A merged request no longer blocks its
APIs. Statuses are refreshed only when somebody opens the project's change history (every 30 s while it is open and a
request is still moving): no background job refreshes them yet ([ADR 0007](docs/adr/0007-merged-change-request-status.md)).

## Architecture

![Planned architecture (nothing shipped yet): the allowlist catalog in the adopter's Git feeds the backend plugin (catalog sync, REST v1, drift job, permissions), which uses the pure engines (merge, drift, diff, patchers) of the common and node packages, stores requests, exceptions, drift and audit in PostgreSQL, and serves the frontend plugin; below, the Service Usage API is read through the gcp-core service, which also opens merge or pull requests in the adopter's IaC repository and records tickets in the optional ITSM](docs/diagrams/architecture.svg)

<!-- Source: docs/diagrams/architecture.json → `python3 .harness/scripts/diagrams-render.py` → .excalidraw (scene,
     editable on excalidraw.com, Excalifont) and .svg. Commit the three files together. -->

## Repository structure

| Path | What it holds |
|---|---|
| `plugins/gcp-api-allowlist` | Frontend plugin (new frontend system, legacy export) |
| `plugins/gcp-api-allowlist-backend` | Backend plugin (New Backend System), `config.d.ts` |
| `plugins/gcp-api-allowlist-common` | Contracts (Zod), permissions, pure engines |
| `plugins/gcp-api-allowlist-node` | Patcher contract, extension point, built-in patchers |
| `schemas/` | Public JSON Schema of the catalog, with valid and invalid examples |
| `templates/` | Adopter kit: app-config, wiring, Terraform IAM, GitLab and GitHub CI |
| `docs/` | Spec, ADRs, decisions, lot plan, IAM permissions, diagrams |

## Progress

<!-- Kept up to date by `/readme-update` at the end of each lot: one line per lot, state re-read from the issues. -->
<!-- harness:begin progress -->
| Lot | Scope | State | Issue / PR |
|---|---|---|---|
| LOT-001 | M1 Backend core: catalog contract and loader, engines, patchers, schema, gcp-core wiring | 🟠 in review | #1 |
| LOT-002 | M2 Self-service UI: project selector, switchboard, batch review, GitOps submission, exceptions | 🔵 in progress | #2 |
| LOT-003 | M3 Admin governance UI: exception queue, drift scan and remediation, sync status, audit log | ⚪ to do | #3 |
| LOT-004 | M4 BI, KPIs, CSV exports, OpenAPI, PostgreSQL end-to-end tests | ⚪ to do | #4 |
<!-- harness:end progress -->

States: ⚪ to do · 🔵 in progress · 🟠 in review · 🔴 blocked · 🟢 shipped.

## Quick start

**Not yet released.** Nothing is published to npm yet; when LOT-002 ships, the install commands appear here and in
[HOW_TO_INTEGRATE.md](HOW_TO_INTEGRATE.md). What you can do today (Node `^24.15.0 || ^26.13.0`; Yarn is the
release committed in `.yarn/releases`):

```bash
git clone git@github.com:gcp-backstage-plugins/backstage-gcp-api-allowlist.git
# or over HTTPS: git clone https://github.com/gcp-backstage-plugins/backstage-gcp-api-allowlist.git
cd backstage-gcp-api-allowlist
yarn install --immutable && yarn tsc && yarn lint && yarn test && yarn build
bash scripts/local-check.sh        # the repository checks, the same as CI
```

No `yarn` launcher? Run `node .yarn/releases/yarn-4.13.0.cjs` in its place. To see how the plugin is configured,
read [`templates/app-config.example.yaml`](templates/app-config.example.yaml); the catalog format is
[`schemas/api-allowlist-catalog.schema.json`](schemas/api-allowlist-catalog.schema.json).

## Part of the suite

This plugin belongs to the GCP plugin suite for Backstage (Belayline is only the agent harness); the shared
conventions are in the suite contract,
[SUITE.md](https://github.com/gcp-backstage-plugins/backstage-gcp-core/blob/claude/idp-backstage-migration-vguvf7/docs/suite/SUITE.md).
Repositories, all under the [`gcp-backstage-plugins`](https://github.com/gcp-backstage-plugins) organization (former
names under `francoisgn/` redirect):

| Repository | What it is |
|---|---|
| [backstage-gcp-core](https://github.com/gcp-backstage-plugins/backstage-gcp-core) | gcp-core: shared foundation (auth, clients, project access, GitOps, ITSM, UI kit) |
| [backstage-gca-license-manager](https://github.com/gcp-backstage-plugins/backstage-gca-license-manager) | Gemini Code Assist license manager |
| [backstage-looker-core-admin](https://github.com/gcp-backstage-plugins/backstage-looker-core-admin) | Looker (Google Cloud core) admin |
| [backstage-gcp-spend-protection](https://github.com/gcp-backstage-plugins/backstage-gcp-spend-protection) | Spend protection: budgets, alerts, reversible caps |
| [backstage-gcp-api-allowlist](https://github.com/gcp-backstage-plugins/backstage-gcp-api-allowlist) | This plugin: GCP API allowlist |
| [backstage-apigeeX-explorer](https://github.com/gcp-backstage-plugins/backstage-apigeeX-explorer) | Apigee X explorer |

## For coding agents

If you are an agent in **your company's** Backstage repository, read [AGENTS.md](AGENTS.md) and follow
[HOW_TO_INTEGRATE.md](HOW_TO_INTEGRATE.md); report every gap upstream before any local patch. If you work **in this
repository**, [CONTRIBUTING.md](CONTRIBUTING.md) and the lots of [docs/LOTS.md](docs/LOTS.md) apply, with the
[Belayline](https://github.com/francoisgn/belayline-agentic-harness) method vendored in `.harness/`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md): an issue first, upstream first for forks, a branch,
`bash scripts/local-check.sh`, a draft PR and a review by a model or person other than the author. Architecture
decisions: [docs/adr/README.md](docs/adr/README.md); operator decisions: [docs/DECISIONS.md](docs/DECISIONS.md).
Security flaws go through [SECURITY.md](SECURITY.md), never a public issue.
Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[Apache License 2.0](LICENSE); see [NOTICE](NOTICE). The vendored harness in `.harness/` keeps its own MIT licence
([.harness/LICENSE](.harness/LICENSE)).
