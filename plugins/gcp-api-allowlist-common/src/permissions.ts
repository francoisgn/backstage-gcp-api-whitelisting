import { createPermission } from '@backstage/plugin-permission-common';

/**
 * View enabled APIs and allowlist status on projects where gcp-core grants `read` or higher (spec §3.1).
 *
 * @public
 */
export const gcpApiAllowlistProjectReadPermission = createPermission({
  name: 'gcp.apiallowlist.project.read',
  attributes: { action: 'read' },
});

/**
 * Submit Enable/Disable GitOps change requests for `allowed` APIs and request exceptions for `restricted` APIs on
 * projects where gcp-core grants `configure` or higher (spec §3.1).
 *
 * @public
 */
export const gcpApiAllowlistProjectTogglePermission = createPermission({
  name: 'gcp.apiallowlist.project.toggle',
  attributes: { action: 'update' },
});

/**
 * Approve or reject exceptions, inspect estate-wide drift, force a catalog sync or a drift scan, export CSV
 * (spec §3.1).
 *
 * @public
 */
export const gcpApiAllowlistAdminManagePermission = createPermission({
  name: 'gcp.apiallowlist.admin.manage',
  attributes: { action: 'update' },
});

/**
 * Every permission of the plugin, registered by the backend with `coreServices.permissionsRegistry`.
 *
 * @public
 */
export const gcpApiAllowlistPermissions = [
  gcpApiAllowlistProjectReadPermission,
  gcpApiAllowlistProjectTogglePermission,
  gcpApiAllowlistAdminManagePermission,
];
