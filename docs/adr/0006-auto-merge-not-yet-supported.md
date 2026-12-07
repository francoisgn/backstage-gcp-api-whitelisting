# 0006 — `autoMergeAllowedTier` is read but not applied until gcp-core can ask for auto-merge

**Status:** Proposed — 2026-12-06 (agent proposal, awaiting the operator: #34)

## Context

Spec §6.3 defines `gcpApiAllowlist.gitops.autoMergeAllowedTier` (default `false`): merge a self-service merge
request of the `allowed` tier once its pipeline passes. ADR 0002 sends every write through the gcp-core GitOps
provider inside `shadowWrite()`. At the pinned gcp-core commits (883d292, still at f2e5d2c)
`GitOpsChangeRequestInput` has no auto-merge field, so the plugin cannot ask GitLab ("auto-merge",
https://docs.gitlab.com/user/project/merge_requests/auto_merge/) or GitHub ("auto-merge",
https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request)
to merge without calling the provider outside gcp-core.

## Decision (proposed)

- The key stays in the configuration schema (backward compatible, default `false`).
- When it is `true`, the backend logs one warning at start and every merge request waits for the normal review: the
  plugin never merges anything itself.
- Auto-merge arrives through gcp-core (an option of `openChangeRequest`), then the plugin sets it only for a batch
  whose APIs are all of the `allowed` tier.

## Consequences

- An adopter who sets the key sees the warning and no auto-merge: no silent behaviour, no write outside gcp-core.
- Alternative rejected: call the GitLab or GitHub API from this plugin (a second write path, its own credentials,
  outside `shadowWrite()`).
