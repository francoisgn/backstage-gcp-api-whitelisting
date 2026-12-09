# Read-only IAM for the GCP API allowlist plugin (ADR 0002, docs/iam-permissions.md).
# The plugin never enables or disables an API: it reads the enabled services and proposes changes by merge request.
# Grant on the folder (or organization) that holds the projects in scope, or project by project.

variable "plugin_service_account_email" {
  description = "Identity the Backstage backend runs as (Workload Identity or attached service account), e.g. <service-account>@<gcp-project-id>.iam.gserviceaccount.com."
  type        = string
}

variable "folder_id" {
  description = "Numeric id of the folder whose projects are in scope (folders/<folder-id>). Leave empty to bind per project."
  type        = string
  default     = ""
}

variable "project_ids" {
  description = "Projects in scope when no folder is given."
  type        = list(string)
  default     = []
}

variable "use_custom_role" {
  description = "true: a custom role with serviceusage.services.list only, on each project; false: the predefined Service Usage Viewer role."
  type        = bool
  default     = false
}

# Predefined role roles/serviceusage.serviceUsageViewer contains serviceusage.services.list and .get, nothing that
# enables or disables a service (https://docs.cloud.google.com/iam/docs/roles-permissions/serviceusage).
resource "google_folder_iam_member" "viewer" {
  count  = var.folder_id != "" && !var.use_custom_role ? 1 : 0
  folder = "folders/${var.folder_id}"
  role   = "roles/serviceusage.serviceUsageViewer"
  member = "serviceAccount:${var.plugin_service_account_email}"
}

resource "google_project_iam_member" "viewer" {
  for_each = var.folder_id == "" && !var.use_custom_role ? toset(var.project_ids) : toset([])
  project  = each.value
  role     = "roles/serviceusage.serviceUsageViewer"
  member   = "serviceAccount:${var.plugin_service_account_email}"
}

# Least privilege: services.list needs serviceusage.services.list on the parent project
# (https://docs.cloud.google.com/service-usage/docs/reference/rest/v1/services/list).
resource "google_project_iam_custom_role" "lister" {
  for_each    = var.use_custom_role ? toset(var.project_ids) : toset([])
  project     = each.value
  role_id     = "gcpApiAllowlistReader"
  title       = "GCP API allowlist reader"
  description = "Lists the enabled services of the project (Backstage GCP API allowlist plugin)."
  permissions = ["serviceusage.services.list"]
}

resource "google_project_iam_member" "lister" {
  for_each = var.use_custom_role ? toset(var.project_ids) : toset([])
  project  = each.value
  role     = google_project_iam_custom_role.lister[each.value].id
  member   = "serviceAccount:${var.plugin_service_account_email}"
}
