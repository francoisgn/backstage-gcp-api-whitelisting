# 0002 — Data access: Service Usage read-only, every change through a GitOps request behind `shadowWrite()`

**Status:** Accepted — 2026-12-06 (operator, spec §7 and SUITE.md §5)

## Context

The plugin needs the APIs enabled on each project the user can access, and must never change a project directly
(spec §7, "Security Guardrails"). Facts (official documentation, read 2026-12-06):

- `services.list`: `GET https://serviceusage.googleapis.com/v1/{parent=*/*}/services`, `parent` such as
  `projects/<gcp-project-number>`; query `filter` accepts exactly `state:ENABLED` and `state:DISABLED`; `pageSize` defaults to 50 and
  cannot exceed 200; `pageToken` / `nextPageToken` paginate. Required permission: `serviceusage.services.list` on the
  parent ([services.list](https://docs.cloud.google.com/service-usage/docs/reference/rest/v1/services/list)).
- The `Service` resource has `name` (`projects/<gcp-project-number>/services/serviceusage.googleapis.com`), `parent`, `config`
  (`config.name`: the DNS address of the service, `config.title`) and `state` (`STATE_UNSPECIFIED`, `DISABLED`,
  `ENABLED`) ([Service](https://docs.cloud.google.com/service-usage/docs/reference/rest/v1/services)).
- `roles/serviceusage.serviceUsageViewer` ("Service Usage Viewer: Ability to inspect service states and operations
  for a consumer project") contains `serviceusage.services.list` and `serviceusage.services.get`, and no permission
  that enables or disables a service
  ([Service Usage roles](https://docs.cloud.google.com/iam/docs/roles-permissions/serviceusage)).

## Options

1. **Enable/disable through `services.enable` / `services.disable`.** ClickOps by proxy, outside review; refused by
   the spec. Rejected.
2. **Read through Service Usage, write only by GitOps requests** (chosen).
3. **Read through Cloud Asset Inventory.** One call for the estate, but a second role and a delay; kept as a later
   option for the drift scan at scale (open question).

## Decision

- The plugin's identity holds `roles/serviceusage.serviceUsageViewer` (or a custom role with
  `serviceusage.services.list` only) on the projects in scope; ADC or Workload Identity Federation, no key (gcp-core).
- Live reads call `services.list` with `filter=state:ENABLED`, `pageSize=200`, following `nextPageToken`; the
  service name is the last segment of `name` (equal to `config.name`).
- Every external write (MR/PR, pipeline trigger, ITSM ticket) goes through gcp-core `shadowWrite()`; shadow mode is
  the default in the example configuration and a skipped write is audited as `shadow_skip`.
- Every external dependency has a deterministic simulated twin selected by configuration (`gcpApiAllowlist.simulated`).

## Consequences

- An adopter grants one read-only role; documented in `docs/iam-permissions.md` and `templates/terraform/`.
- Open question: the cost of a daily drift scan over thousands of projects with `services.list` (quota per project
  per minute is not stated on the reference page); measured in LOT-003 before choosing Cloud Asset Inventory.
