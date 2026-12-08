# 0007 — A merged request is stored `MERGED`; `APPLIED` means the live state shows the batch

**Status:** Accepted — 2026-12-07 (operator decision on #36; proposed by an agent after the LOT-002 review on
2026-12-06)

## Context

Spec §6.1 lists the statuses of a change request as `PENDING_APPROVAL`, `MR_OPEN`, `APPLIED`, `REJECTED` and
`FAILED`, and §4.2 item 4 shows `MR_OPEN`, `PIPELINE_RUNNING`, `APPLIED`, `FAILED` or `REJECTED` in the history. The
first implementation stored `APPLIED` when a merged request had a green pipeline, `FAILED` for a failed or cancelled
one, and kept `MR_OPEN` when the pipeline was `unknown`. gcp-core's GitOps provider reports the pipeline of the
request head, before the merge (`getPipelineStatus`, `PipelineState` of
`@gcp-backstage/backstage-plugin-gcp-core-common` at the pinned commits 883d292, e679b25, f2e5d2c and 11f268d), and gives `unknown` when
the forge reports none (a GitLab merge request without a head
pipeline, a GitHub pull request whose CI reports commit statuses rather than check runs, an apply that runs only on
the target branch). Two failures followed: a merged request with an `unknown` pipeline stayed `MR_OPEN` for good and
blocked its APIs; and `APPLIED` said the apply happened when only the plan before the merge had passed.

## Decision

- A sixth stored status, `MERGED`: the request was merged; it is final for the GitOps tracker and no longer blocks its
  APIs, whatever the pipeline before the merge said.
- `APPLIED` is stored only when the live Service Usage state of the project shows the batch: every API it enables is
  enabled, every API it disables is not (`isBatchApplied`, a pure engine). The history reads the live state once per
  load when it holds a `MERGED` request.
- Nothing runs in the background: statuses are refreshed when somebody opens the history. A scheduled refresh can
  come with the drift scan job (LOT-003) if adopters need it.

## Consequences

- No request blocks its APIs for ever after a merge; the history says what was observed (`MERGED`, then `APPLIED`).
- A merged request whose apply failed stays `MERGED`; the drift scan and the switchboard's live state show the gap.
- `MERGED` is a new value of the REST `status` field: a client that switches on the five values of the spec must
  treat an unknown value as "not open" (the frontend of this repository does).
- Alternative rejected: keep the five values and store `APPLIED` on merge (the status would claim an apply nobody
  observed), or keep `MR_OPEN` until the live state shows the batch (a failed apply would block the APIs for ever).
