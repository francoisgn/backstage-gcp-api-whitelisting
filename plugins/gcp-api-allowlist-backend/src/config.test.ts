import { ConfigReader } from '@backstage/config';
import { readAllowlistConfig } from './config';

describe('readAllowlistConfig', () => {
  it('applies the documented defaults (config.d.ts), shadow mode on', () => {
    const settings = readAllowlistConfig(
      new ConfigReader({ gcpApiAllowlist: {} }),
    );

    expect(settings).toEqual({
      configured: true,
      shadowMode: true,
      simulated: false,
      catalog: {
        source: 'git',
        branch: 'main',
        syncScheduleCron: '*/30 * * * *',
      },
      gitops: {
        targetBranch: 'main',
        patcher: 'tfvars-list',
        filePathTemplate: 'projects/{environment}/{projectId}/apis.auto.tfvars',
        variableName: 'activate_apis',
        autoMergeAllowedTier: false,
        branchPrefix: 'backstage/api-allowlist',
      },
      itsm: { recordSelfServiceChanges: true, recordExceptionDecisions: true },
      driftScan: {
        enabled: true,
        scheduleCron: '0 4 * * *',
        ignoreServices: [],
      },
    });
  });

  it('reports a missing section as not configured', () => {
    expect(readAllowlistConfig(new ConfigReader({})).configured).toBe(false);
  });

  it('reads every key', () => {
    const settings = readAllowlistConfig(
      new ConfigReader({
        gcpApiAllowlist: {
          shadowMode: false,
          simulated: true,
          catalog: {
            source: 'local',
            filePath: 'catalog/allowlist.yaml',
            syncScheduleCron: '0 * * * *',
          },
          gitops: {
            targetRepoUrl: 'https://git.example.com/platform/iac.git',
            patcher: 'yaml-list',
            variableName: 'gcp.enabled_apis',
          },
          driftScan: { ignoreServices: ['example.googleapis.com'] },
        },
      }),
    );

    expect(settings.shadowMode).toBe(false);
    expect(settings.simulated).toBe(true);
    expect(settings.catalog).toMatchObject({
      source: 'local',
      filePath: 'catalog/allowlist.yaml',
    });
    expect(settings.gitops).toMatchObject({
      targetRepoUrl: 'https://git.example.com/platform/iac.git',
      patcher: 'yaml-list',
      variableName: 'gcp.enabled_apis',
    });
    expect(settings.driftScan.ignoreServices).toEqual([
      'example.googleapis.com',
    ]);
  });

  it.each([
    [{ catalog: { source: 'svn' } }, 'gcpApiAllowlist.catalog.source'],
    [
      { gitops: { targetRepoUrl: 'http://git.example.com/iac.git' } },
      'gcpApiAllowlist.gitops.targetRepoUrl',
    ],
    [
      { catalog: { url: 'ftp://git.example.com/c.git' } },
      'gcpApiAllowlist.catalog.url',
    ],
  ])('refuses %j, naming the key', (section, key) => {
    expect(() =>
      readAllowlistConfig(new ConfigReader({ gcpApiAllowlist: section })),
    ).toThrow(key);
  });
});
