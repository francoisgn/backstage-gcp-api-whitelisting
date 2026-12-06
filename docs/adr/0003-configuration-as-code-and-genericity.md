# 0003 — Configuration as code and genericity: nothing company-specific in the repository

**Status:** Accepted — 2026-12-06 (operator, `repo.genericity`, SUITE.md hard rules)

## Context

The plugin is open source and adopted by organisations that must not patch it to fit (SUITE.md §6–§7). The catalog
content, the IaC layout, the ITSM project and the Git hosts differ for every adopter (spec §2).

## Decision

- No company-specific value in the repository: no project id or number, organisation, domain other than
  `example.com` / `.test` placeholders, host, service account, group, team or person. Everything is a configuration
  key under `gcpApiAllowlist` with a neutral default or a placeholder, documented in
  `templates/app-config.example.yaml`.
- The catalog content (which API is allowed, restricted, forbidden or locked) is adopter data in the adopter's Git
  repository, never in this one; the repository ships only an anonymous example catalog for tests and simulators.
- Environment names are opaque strings from the catalog and the configuration; code never compares an environment
  to a literal.
- `scripts/genericity-check.py` (ported from the reference repository) enforces it in CI and
  `scripts/local-check.sh`; an exception is an allow-list line with its reason.

## Consequences

- A fork that needs a new knob proposes the variable upstream (Fork change), not its value (AGENTS.md).
