# APIs of the project, managed through the GCP API allowlist plugin.
project_id = "<gcp-project-id>"

# activate_apis = ["old.googleapis.com"]
activate_apis = [
  // legacy
  "bigquery.googleapis.com",
  # Core
  "compute.googleapis.com", # VMs
  "pubsub.googleapis.com",
  /* keep at the end */
] # end of list

activate_apis_extra = ["z.googleapis.com"]

labels = {
  team = "example"
}
