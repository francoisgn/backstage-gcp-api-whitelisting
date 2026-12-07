import { isSuitePermissionName } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import {
  gcpApiAllowlistAdminManagePermission,
  gcpApiAllowlistPermissions,
  gcpApiAllowlistProjectReadPermission,
  gcpApiAllowlistProjectTogglePermission,
} from './permissions';

describe('permissions', () => {
  it('declares the three permissions of spec §3.1 with the suite prefix gcp.apiallowlist (D6)', () => {
    expect(gcpApiAllowlistPermissions.map(p => p.name)).toEqual([
      'gcp.apiallowlist.project.read',
      'gcp.apiallowlist.project.toggle',
      'gcp.apiallowlist.admin.manage',
    ]);
    gcpApiAllowlistPermissions.forEach(p =>
      expect(isSuitePermissionName(p.name)).toBe(true),
    );
  });

  it('marks the read permission as a read and the others as updates', () => {
    expect(gcpApiAllowlistProjectReadPermission.attributes.action).toBe('read');
    expect(gcpApiAllowlistProjectTogglePermission.attributes.action).toBe(
      'update',
    );
    expect(gcpApiAllowlistAdminManagePermission.attributes.action).toBe(
      'update',
    );
  });
});
