import * as api from './index';

describe('gcp-api-allowlist-node', () => {
  it('exports the built-in patchers and the extension point', () => {
    expect(api.BUILT_IN_PATCHER_IDS).toEqual([
      'tfvars-list',
      'yaml-list',
      'json-list',
    ]);
    expect(api.gcpApiGitOpsPatcherExtensionPoint.id).toBe(
      'gcp-api-allowlist.gitops-patchers',
    );
  });
});
