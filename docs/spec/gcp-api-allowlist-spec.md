# Open-Source Backstage Plugin Specification: GCP API Whitelist & Self-Service GitOps (`gcp-api-whitelist`)

> **Document Type:** Functional & Technical Specification (Outsourcing / RFP Ready)  
> **Target Ecosystem:** Backstage (New Backend System + React Frontend)  
> **Shared Dependency:** `gcp-core` (for project scoping, GitOps PR/MR engine, ITSM/Jira hook, ADC/WIF)  
> **Target License:** Apache License 2.0 (Open Source)  
> **Version:** 1.0  
> **Date:** 2026-12-02  

---

## 1. Executive Summary & Objectives

### 1.1 Purpose
`gcp-api-whitelist` is an open-source Backstage plugin that provides **governed, GitOps-driven self-service management of Google Cloud APIs** (`serviceusage.googleapis.com`) across an organization's GCP projects.

In enterprise GCP environments, allowing developers to enable arbitrary APIs creates security, compliance, and cost risks (e.g., enabling expensive AI/GPU services or unapproved data-egress APIs), while requiring manual platform tickets for every standard API slows delivery. This plugin solves both problems:
1. Platform/Security teams maintain a **declarative GitOps YAML catalog** of GCP APIs classified by governance tier (*Allowed / Self-Service*, *Restricted / Needs Approval*, *Forbidden*).
2. Authorized project users see all currently enabled APIs on the projects they have access to (resolved via `gcp-core`) and toggle approved APIs via **simple Enable / Disable switches**.
3. Every change is executed **strictly via GitOps** (opening a GitLab MR / GitHub PR and/or triggering a Terraform/OpenTofu workflow) rather than direct ClickOps, and optionally **recorded in an ITSM/ticketing system** (e.g., Jira) with full auditability (*who, when, which project, which APIs, MR/PR link*).

### 1.2 Three Functional Pillars
1. **User Self-Service UI:** Scoped project selector, live view of enabled vs. cataloged APIs, Enable/Disable switches with batch diff preview, one-click GitOps submission (MR/PR creation + pipeline status tracking), and request for restricted APIs.
2. **Admin / Security Governance UI:** Restricted-API exception approval queue, drift monitor (detecting APIs enabled on projects outside the approved whitelist), GitOps catalog sync status, and append-only audit log (with Jira/ITSM ticket & MR/PR links).
3. **Admin BI / KPI / Reporting UI:** Estate-wide API adoption metrics, compliance rate (`%` of projects with zero unapproved APIs), top enabled/requested APIs, self-service vs. exception volume, lead time to apply, and audited CSV exports.

---

## 2. Scope Boundary: Open-Source Core vs. Enterprise-Specific Extensions

| Capability | Placement | Rationale & Integration Mechanism |
| :--- | :---: | :--- |
| **Declarative GitOps Whitelist Catalog Loader** (reads YAML from GitLab/GitHub/local repo with schema validation & caching) | **OSS Core** | Standard GitOps pattern; any organization plugs in its own YAML repository. |
| **Live GCP Enabled-APIs Reader** (`serviceusage.googleapis.com` read-only scan per project + scheduled drift scan) | **OSS Core** | Standard GCP Service Usage API. |
| **User Self-Service Toggle UI** (scoped by `gcp-core`, category filters, search, batch Enable/Disable diff preview, status tracker) | **OSS Core** | Universal developer self-service experience. |
| **Pluggable GitOps Workflow Engine** (via `gcp-core`: GitLab MR / GitHub PR creation, deterministic Terraform `.tfvars` / YAML / JSON patcher, pipeline trigger & status polling) | **OSS Core** | Clean GitOps execution without hardcoding any organization's Terraform module internals. |
| **Pluggable ITSM / Audit Recorder** (via `gcp-core`: Jira REST v2/v3, GitLab/GitHub Issues, Webhook, internal PostgreSQL audit log) | **OSS Core** | Traces *who, when, project, APIs enabled/disabled, MR/PR URL* automatically. |
| **Restricted-API Exception Workflow & Drift Dashboard** (Admin UI + BI/KPIs + CSV exports) | **OSS Core** | Essential governance control plane for security & platform teams. |
| **Organization's Whitelist YAML Content** (which specific GCP APIs are Allowed / Restricted / Forbidden) | **Configuration / GitOps Data** | Maintained in the adopting organization's Git repository; zero code change. |
| **Target Terraform Module / Repository Layout** (exact `.tfvars` key or HCL structure modified by the PR/MR) | **Configuration / Template** | Configured via built-in patcher templates (`tfvars-list`, `yaml-list`, `json-path`) or a custom `GcpGitOpsPatcher` extension (~50 LoC) if bespoke HCL is used. |
| **Corporate Jira Workflow / Custom Fields** (specific project key, custom field IDs, transition rules) | **Configuration / Extension** | Standard Jira fields via `app-config.yaml`; bespoke transitions via `GcpItsmHook`. |

---

## 3. Architecture & Backstage Integration

```mermaid
flowchart LR
  subgraph Backstage["Backstage IDP"]
    FE["Frontend Plugin<br/>(My Projects · Governance Admin · BI)"]
    BE["Backend Plugin<br/>(REST API · Catalog Loader · Drift Job)"]
    CORE["gcp-core<br/>(Access Resolver · GitOps · ITSM)"]
    DB[("PostgreSQL<br/>(Requests · Drift · Audit)")]
  end

  subgraph GitOps["GitOps & ITSM"]
    CAT["Whitelist YAML Repo<br/>(GitLab / GitHub)"]
    TF["Project IaC Repo<br/>(MR/PR + TF Pipeline)"]
    JIRA["ITSM / Jira<br/>(Who · When · Diff)"]
  end

  subgraph GCP["Google Cloud Platform"]
    SU["Service Usage API<br/>(Read-Only Live State)"]
  end

  FE --> BE
  BE --- CORE
  BE --- DB
  CAT -->|Periodic Sync| BE
  SU -->|Live Read & Drift Scan| BE
  CORE -->|Create MR/PR & Trigger TF| TF
  CORE -.->|Optional Audit Ticket| JIRA
```

### 3.1 Permissions (`gcp-api-whitelist-common`)
- `gcp.apiwhitelist.project.read`: View enabled APIs and whitelist status on projects where `gcp-core` grants `read` or higher.
- `gcp.apiwhitelist.project.toggle`: Submit Enable/Disable GitOps change requests for `allowed` APIs and request exceptions for `restricted` APIs on projects where `gcp-core` grants `configure` or higher.
- `gcp.apiwhitelist.admin.manage`: Approve/reject restricted-API exceptions, inspect estate-wide drift, force catalog sync or drift scan, export CSV.

---

## 4. Functional Specification

### 4.1 Declarative Whitelist YAML Specification
The plugin reads a versioned YAML file from Git (GitLab/GitHub) or local path, validated on load (invalid YAML keeps the last known good catalog and raises an admin alert):

```yaml
apiVersion: gcp-api-whitelist.backstage.io/v1
kind: ApiWhitelistCatalog
metadata:
  name: enterprise-gcp-apis
  updatedAt: "2026-12-01"
apis:
  - service: bigquery.googleapis.com
    displayName: BigQuery API
    category: Data & Analytics
    tier: allowed                    # allowed | restricted | forbidden
    description: Serverless enterprise data warehouse.
    environments: [dev, staging, prod]
    costImpact: medium               # low | medium | high
    dependencies: []
    docsUrl: https://cloud.google.com/bigquery/docs

  - service: aiplatform.googleapis.com
    displayName: Vertex AI API
    category: AI & Machine Learning
    tier: restricted                 # Requires admin/security approval before MR/PR is opened
    description: Unified AI platform (models, training, endpoints).
    environments: [dev, staging, prod]
    costImpact: high
    approvalGuidance: "Specify target models, estimated monthly spend, and data classification."

  - service: cloudresourcemanager.googleapis.com
    displayName: Cloud Resource Manager
    category: Core Platform
    tier: locked                     # Enabled by platform baseline; cannot be disabled via self-service
    description: Required for project metadata and IAM management.
```

### 4.2 Pillar 1 — End-User Self-Service UI (`/gcp-api-whitelist`)
1. **Project Selector:** Lists only GCP projects where the user has access (`gcp-core`). Shows environment badge, enabled API count, and any active drift warning.
2. **API Catalog & Switch Board:**
   - Displays all cataloged APIs (grouped/filterable by `Category`, `Tier`, `State: Enabled / Disabled / Pending MR`, `Cost Impact`, plus instant search) **plus** any currently enabled APIs not in the catalog (flagged as `UNCATALOGED / DRIFT`).
   - **Switches:**
     - `tier: allowed` → Interactive **Enable / Disable switch** (disabled if user only has `read` access).
     - `tier: restricted` → **Request Exception** button (opens justification modal; once approved by Admin, automatically triggers the GitOps MR/PR).
     - `tier: forbidden` → Locked OFF with explanation tooltip.
     - `tier: locked` → Locked ON (baseline platform dependency; cannot be turned off).
   - **Dependency & Impact Hints:** Warns before disabling an API if dependent APIs are active or if the API is marked high-impact.
3. **Batch Review & GitOps Submission:**
   - Users can stage multiple toggles in one session (`+2 to enable, -1 to disable`), review the exact diff, add an optional change reason, and click **Apply via GitOps**.
   - Backend invokes `gcp-core` GitOps provider to:
     1. Generate a deterministic branch & commit modifying the project's IaC file (e.g., `enabled_apis` list in `<project>.tfvars` or `apis.yaml`).
     2. Open a **GitLab MR / GitHub PR** (optionally auto-merging / triggering Terraform apply if configured for `tier: allowed`, or awaiting standard CI/CD review).
     3. Invoke `gcp-core` ITSM hook (e.g., **Jira**) to log the change (*actor, timestamp, project, APIs added/removed, MR/PR URL*).
4. **Change History & Live Pipeline Tracker:**
   - Per-project table showing recent change requests: `date`, `actor`, `APIs added/removed`, `GitOps status` (`MR_OPEN` / `PIPELINE_RUNNING` / `MERGED` / `APPLIED` / `FAILED` / `REJECTED`; `MERGED` added by operator decision of 2026-12-07, ADR 0007), clickable links to the MR/PR and Jira ticket.

### 4.3 Pillar 2 — Admin / Security Governance UI
- **Restricted-API Exception Queue:**
  - Server-side paginated/filterable list of pending exception requests (`project`, `environment`, `requested API`, `requester`, `justification`, `date`).
  - **Approve:** Optionally sets an expiry date on the exception; immediately triggers the GitOps MR/PR + ITSM record.
  - **Reject:** Mandatory reason, audited, notifies requester.
- **Estate Drift Monitor:**
  - Scheduled job (`api-drift-scan`, e.g., daily) reads `serviceusage.googleapis.com` across scoped projects and flags:
    - `FORBIDDEN_ENABLED`: A `forbidden` API is active on a project (Critical).
    - `UNAPPROVED_RESTRICTED`: A `restricted` API is active without an approved exception (Warning).
    - `UNCATALOGED_ENABLED`: An API not present in the YAML catalog is active (Info/Warning).
  - Admins can **Accept / Grant Retroactive Exception** or **Generate Remediation MR** (opens a GitOps MR to disable the non-compliant API).
- **Catalog Sync Status:** Displays active Git commit SHA, last sync time, API counts per tier, validation errors (if any), and **Sync Now** button.
- **Audit Log:** Append-only journal of all toggles, exception decisions, MR/PR links, and ITSM ticket keys.

### 4.4 Pillar 3 — Admin BI / KPI / Reporting UI
- **KPI Tiles:** Total monitored projects, Compliant projects `%` (zero forbidden/unapproved APIs), Open drift findings, Pending exceptions, Self-service changes (30d).
- **Charts & Breakdowns (14 / 30 / 90 days):**
  - Self-service changes vs. exception requests over time.
  - Top 15 most enabled APIs across the estate (with click-through to affected projects).
  - Top 10 most requested restricted APIs (informs platform team on what to promote to `allowed`).
  - Drift trend over time (open vs. remediated).
  - Median time from user toggle to GitOps MR merged / applied.
- **Audited CSV Export** on all tables (sanitized against formula injection).

---

## 5. GitOps Patcher & Extension Points

### 5.1 `gcpApiGitOpsPatcherExtensionPoint`
Allows adapting how the plugin modifies the target IaC repository without forking:

```ts
export interface ApiChangePatchInput {
  projectId: string;
  environment?: string;
  currentFileContent: string;
  apisToEnable: string[];
  apisToDisable: string[];
  actorEmail: string;
}

export interface GcpApiGitOpsPatcher {
  readonly id: string;
  resolveTargetFilePath(projectId: string, environment?: string): string;
  applyPatch(input: ApiChangePatchInput): string;   // Returns deterministic updated file content
}
```

**Built-in OSS Patchers:**
1. `yaml-list`: Updates a sorted YAML array at a configurable key path (e.g., `gcp.enabled_apis`).
2. `json-list`: Updates a sorted JSON array at a configurable JSONPath.
3. `tfvars-list`: Updates a sorted HCL/Terraform list variable (e.g., `activate_apis = [...]`) in a `.tfvars` file, preserving comments and formatting.

---

## 6. Data Model, API & Configuration

### 6.1 Core PostgreSQL Tables (Knex Migrations)
- `api_catalog_cache`: Parsed snapshot of the GitOps YAML catalog (`service` PK, `display_name`, `category`, `tier`, `environments_json`, `cost_impact`, `metadata_json`, `commit_sha`, `synced_at`).
- `api_change_requests`: Every self-service toggle batch or restricted-API exception (`id`, `project_id`, `actor_email`, `kind` [`SELF_SERVICE`/`EXCEPTION`], `apis_enable_json`, `apis_disable_json`, `justification`, `status` [`PENDING_APPROVAL`/`MR_OPEN`/`MERGED`/`APPLIED`/`REJECTED`/`FAILED`; `MERGED` added and `APPLIED` meaning "the live Service Usage state shows the batch" by operator decision of 2026-12-07, ADR 0007], `approved_by`, `decision_reason`, `mr_url`, `pipeline_url`, `itsm_ticket_key`, `itsm_ticket_url`, `created_at`, `updated_at`).
- `api_exceptions`: Approved restricted-API exceptions per `(project_id, service)` with optional `expires_at`, `approved_by`, `reason`.
- `api_drift_findings`: Detected drift (`id`, `project_id`, `service`, `kind` [`FORBIDDEN_ENABLED`/`UNAPPROVED_RESTRICTED`/`UNCATALOGED_ENABLED`], `detected_at`, `resolved_at`, `resolution`).
- `api_audit_log`: Append-only audit log.

### 6.2 Core REST Endpoints (`/api/gcp-api-whitelist`)
- `GET /catalog` — Returns active YAML catalog metadata & entries.
- `GET /projects` — Lists scoped projects (via `gcp-core`) with compliance summary.
- `GET /projects/:projectId/apis` — Merges live `serviceusage.googleapis.com` enabled APIs with catalog tiers, active exceptions, and pending MRs.
- `POST /projects/:projectId/changes` — Submits a batch of `allowed` API toggles (triggers GitOps MR/PR + ITSM record).
- `POST /projects/:projectId/exceptions` — Submits a `restricted` API exception request.
- `GET /projects/:projectId/history` — Change & MR/PR history for the project.
- `GET /admin/exceptions` / `POST /admin/exceptions/:id/approve` | `reject` — Exception approval workflow.
- `GET /admin/drift` (+ `.csv`) / `POST /admin/drift/:id/remediate` — Drift triage & remediation MR generation.
- `GET /obs/summary?days=30` — BI & KPI metrics.
- `POST /super/catalog/sync` / `POST /super/jobs/drift-scan/run` — Manual sync / scan triggers.

### 6.3 Configuration (`app-config.yaml`)
```yaml
gcpApiWhitelist:
  catalog:
    source: git                       # git | local
    url: https://gitlab.example.com/platform/gcp-api-catalog.git
    branch: main
    filePath: apis/whitelist.yaml
    syncScheduleCron: "*/30 * * * *"

  gitops:
    targetRepoUrl: https://gitlab.example.com/platform/gcp-projects-iac.git
    targetBranch: main
    patcher: tfvars-list              # tfvars-list | yaml-list | json-list | custom
    filePathTemplate: "projects/{environment}/{projectId}/apis.auto.tfvars"
    variableName: activate_apis
    autoMergeAllowedTier: false       # True = auto-merge MR when CI plan passes (optional)
    branchPrefix: "backstage/api-whitelist"

  itsm:
    recordSelfServiceChanges: true    # Records who/when/project/APIs/MR in Jira via gcp-core
    recordExceptionDecisions: true

  driftScan:
    enabled: true
    scheduleCron: "0 4 * * *"
    ignoreServices:
      - "cloudaicompanion.googleapis.com"
```

---

## 7. Testing, Simulator & Delivery Milestones
- **Simulated Mode:** Built-in mock for `serviceusage.googleapis.com`, local YAML catalog fixture, and dry-run GitOps/ITSM providers for zero-cloud local development and CI.
- **Security Guardrails:**
  - Plugin service account holds **strictly read-only** GCP permission (`roles/serviceusage.serviceUsageViewer`) — never mutates GCP APIs directly.
  - All changes pass through reviewed GitOps pipelines and are logged with actor identity + ITSM ticket reference.
- **Milestones:**
  - **M1:** Backend core, YAML catalog loader & validator, `serviceusage` live reader, PostgreSQL schema, `gcp-core` scoping + GitOps patchers (`tfvars-list`, `yaml-list`, `json-list`) + ITSM hook integration.
  - **M2:** End-User Self-Service UI (project selector, categorized switchboard, batch diff review, GitOps MR/PR creation & status tracker, restricted-API request flow).
  - **M3:** Admin Governance UI (exception approval queue, scheduled drift scan & remediation MR generator, audit log).
  - **M4:** BI / KPI Reporting UI, CSV exports, OpenAPI spec, PostgreSQL E2E tests, Apache-2.0 documentation.
