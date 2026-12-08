# Operator decisions

The operator's **standing** decisions, read by every agent before it acts. Only rows `in force` bind. A decision
given in a comment or in chat is not one until it is recorded here: the agent that receives it adds the row in its
next commit, quotes the source (link, date), and until then says "recorded: not yet". A new decision that contradicts
one in force names it: the old row becomes `replaced by <date>` (a freeze that ends: `lifted <date>`), so a scope key
has at most one row `in force` (`.harness/scripts/decisions-check.py`, run by the docs job; delete this file to
switch the rule off).

Newest first. Scope key: short and stable (`children.max`, `merge.policy`). One sentence per decision. Status:
`in force`, `replaced by <date>` or `lifted <date>`. Not here: architecture decisions (`docs/adr/`) and one-off
answers that are not standing rules.

The suite decisions D1–D12 are defined in
[SUITE.md](https://github.com/gcp-backstage-plugins/backstage-gcp-core/blob/claude/idp-backstage-migration-vguvf7/docs/suite/SUITE.md); only those that
bind this repository are recorded here.

| Date | Scope key | Decision | Source | Status |
|---|---|---|---|---|
| 2026-12-07 | `change.status-merged` | #36 accepted: a merged request is stored `MERGED` (final, no longer blocking its APIs) and becomes `APPLIED` only when the live Service Usage state shows the batch, a sixth status beside the five of spec §6.1 (spec §6.1 and §4.2 updated); ADR 0007 Accepted. | Operator, orchestrator session of 2026-12-07 (#36) | in force |
| 2026-12-07 | `review.cycle-bound-exception` | The bound of 3 review cycles per PR is lifted once for LOT-002 (#35): a round 4 limited to the delta of the round-3 fixes. | Operator, orchestrator session of 2026-12-07 | in force |
| 2026-12-07 | `merge.g2-conditions` | G2 merge requires (1) an adversarial verdict APPROVED, (2) CI green, (3) zero unresolved review thread (CodeRabbit or human), each fixed, or answered with a justification or a follow-up issue link, then resolved, (4) the issues closed by the PR (`Closes #n`) and the security issues closed; other deferred findings stay open with a label and a link. | Operator, orchestrator session of 2026-12-07 | in force |
| 2026-12-06 | `npm.scope` | G4: the suite is the GCP plugin suite for Backstage (Belayline is only the harness), GitHub organisation `gcp-backstage-plugins`, npm scope `@gcp-backstage`; this repository switches from `@belayline` (outside `.harness/`) at the gcp-core pin bump that ships the rename (gcp-core #34). | Operator, session of 2026-12-06 | in force |
| 2026-12-06 | `deps.audit` | G5: transitive advisories are handled once for the suite with identical root `resolutions`, each version checked against its advisory and removed at the next Backstage bump: `ws` ^8.23.0; `websocket-driver` ^0.8.3 (version 0.8.3 was exempted from the 7-day age gate by the operator from 2026-12-07 until it cleared the gate on 2026-12-08; no pre-approval left in `.yarnrc.yml`); `tar` ^7.5.24 with a dated exception in `scripts/yarn-audit.sh` (advisories 1251785 and 1251786 added by operator decision of 2026-12-08) for the tar advisories fixed only in tar 8 (risk accepted: tar 8 breaks Backstage's URL reader), removed when Backstage moves to tar 8 (gcp-core #37). | Operator, session of 2026-12-06 (gcp-core #26, same row in gcp-core's `docs/DECISIONS.md`) | in force |
| 2026-12-06 | `deps.audit` | G5: high advisories in transitive dependencies are fixed by targeted root `resolutions` (`tar`, `ws` >= 8.23.0, `websocket-driver` >= 0.8.3), identical in every suite repository, each version checked against its advisory, removed at the next Backstage bump (gcp-core #26). | Operator, session of 2026-12-06 | replaced by 2026-12-06 |
| 2026-12-06 | `merge.policy` | G2: one draft PR from the session branch to `master` (#35); agents keep pushing to the session branch and never merge or change the PR state; the orchestrator moves it to Ready and merges once every review verdict is APPROVED and CI is green. | Operator, session of 2026-12-06 | in force |
| 2026-12-06 | `patcher.json-path` | The `json-list` patcher takes a dotted path of object keys, not a full JSONPath (spec §2 names `json-path`, §5 `json-list`); ADR 0005, #31. | Operator, session of 2026-12-06 | in force |
| 2026-12-06 | `catalog.api-version` | The catalog is `apiVersion: gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1`, `kind: ApiAllowlistCatalog`; no alias, any other value fails validation with a message naming the expected one; ADR 0004, #30. | Operator, session of 2026-12-06 | in force |
| 2026-12-06 | `naming.allowlist` | D6 as amended for #30: "allowlist" everywhere in code, UI and docs (plugin id `gcp-api-allowlist`, config root `gcpApiAllowlist`, permissions `gcp.apiallowlist.*`); "whitelist" stays only as a search keyword in the README and the repository topics, with no catalog alias. | Operator, session of 2026-12-06 | in force |
| 2026-12-06 | `catalog.tiers` | The catalog has four tiers, `allowed`, `restricted`, `forbidden` and `locked` (enabled by the platform baseline, never toggled by self-service); a `locked` API that is not enabled where it applies raises the drift finding `LOCKED_DISABLED` (warning); ADR 0004, #29. | Operator, session of 2026-12-06 | in force |
| 2026-12-06 | `naming.allowlist` | D6: "allowlist" everywhere in code, UI and docs (plugin id `gcp-api-allowlist`, config root `gcpApiAllowlist`, permissions `gcp.apiallowlist.*`); "whitelist" stays only as a search keyword (README, topics) and as a backward-compatible catalog alias. | Operator, session of 2026-12-06 | replaced by 2026-12-06 |
| 2026-12-06 | `upstream.issues` | Q8: forks and adopters report upstream first; `Upstream issues: ask` (the agent drafts, the owner approves). | Operator, session of 2026-12-06 (SUITE.md §7) | in force |
| 2026-12-06 | `adopter.kit` | D12: the repository ships `HOW_TO_INTEGRATE.md`, `templates/` (config, wiring, Terraform IAM, GitLab and GitHub CI) and `docs/iam-permissions.md` as a public contract, Jira Data Center and Cloud, GitLab and GitHub. | Operator, session of 2026-12-06 (SUITE.md §6) | in force |
| 2026-12-06 | `npm.publication` | D5: until npm publication, gcp-core packages are consumed as a Yarn git dependency pinned to a commit; a bump is a normal PR. | Operator, session of 2026-12-06 (SUITE.md §2) | in force |
| 2026-12-06 | `npm.scope` | D4: packages are published under the `@belayline` scope (`@belayline/backstage-plugin-gcp-api-allowlist`, `-backend`, `-common`, `-node`). | Operator, session of 2026-12-06 (SUITE.md §2) | replaced by 2026-12-06 |
| 2026-12-06 | `core.shape` | D2: the shared foundation gcp-core is a service (`gcpCoreServiceRef`), not a plugin; this plugin uses its project resolver, Service Usage client, GitOps provider, ITSM hook and helpers. | Operator, session of 2026-12-06 (SUITE.md §4) | in force |
| 2026-12-06 | `repo.genericity` | No company-specific value in the repository; everything is configuration with a neutral default or a placeholder, overridden by the adopter's YAML in GitOps. | Operator, session of 2026-12-06 (SUITE.md hard rules) | in force |

## Proposed, awaiting the operator

Deviations from the spec that an agent proposes (each with its ADR and a `status: needs-decision` issue). They do not
bind until the operator accepts them; the accepted one moves to the table above as `in force`. Kept outside the
table because `.harness/scripts/decisions-check.py` knows no `proposed` status.

- 2026-12-06 · `gitops.auto-merge` · `autoMergeAllowedTier: true` logs a warning and merge requests wait for review until gcp-core's GitOps provider can ask for auto-merge (spec §6.3); ADR 0006, #34. Source: Agent proposal, 2026-12-06. Status: proposed.
