import { ConfigReader } from '@backstage/config';
import {
  AllowlistSettings,
  readAllowlistConfig,
  requestPageUrl,
} from './config';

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
    [
      { gitops: { branchPrefix: 'b'.repeat(101) } },
      'gcpApiAllowlist.gitops.branchPrefix',
    ],
  ])('refuses %j, naming the key', (section, key) => {
    expect(() =>
      readAllowlistConfig(new ConfigReader({ gcpApiAllowlist: section })),
    ).toThrow(key);
  });

  it('accepts a branch prefix of 100 characters, so that every branch stays under 200', () => {
    const branchPrefix = 'b'.repeat(100);
    expect(
      readAllowlistConfig(
        new ConfigReader({ gcpApiAllowlist: { gitops: { branchPrefix } } }),
      ).gitops.branchPrefix,
    ).toBe(branchPrefix);
  });
});

describe('boolean keys given as ${ENV_VAR} strings', () => {
  const KEYS: Array<[string, (s: AllowlistSettings) => boolean]> = [
    ['shadowMode', s => s.shadowMode],
    ['simulated', s => s.simulated],
    ['gitops.autoMergeAllowedTier', s => s.gitops.autoMergeAllowedTier],
    ['itsm.recordSelfServiceChanges', s => s.itsm.recordSelfServiceChanges],
    ['itsm.recordExceptionDecisions', s => s.itsm.recordExceptionDecisions],
    ['driftScan.enabled', s => s.driftScan.enabled],
  ];
  const withKey = (key: string, value: unknown) => {
    const data: Record<string, any> = {};
    const parts = key.split('.');
    let node = data;
    for (const part of parts.slice(0, -1)) node = node[part] = {};
    node[parts[parts.length - 1]] = value;
    return new ConfigReader({ gcpApiAllowlist: data });
  };

  it.each(KEYS)(
    '%s accepts the strings "true" and "false" (gcp-core configBoolean)',
    (key, get) => {
      expect(get(readAllowlistConfig(withKey(key, 'true')))).toBe(true);
      expect(get(readAllowlistConfig(withKey(key, 'false')))).toBe(false);
      expect(get(readAllowlistConfig(withKey(key, ' FALSE ')))).toBe(false);
    },
  );

  it.each(KEYS)(
    '%s refuses any other string at start, never falling back to the default',
    key => {
      for (const value of [
        'yes',
        '1',
        '0',
        '',
        'off',
        'tru',
        '${SHADOW_MODE}',
      ]) {
        expect(() => readAllowlistConfig(withKey(key, value))).toThrow(
          `gcpApiAllowlist.${key}`,
        );
      }
      expect(() => readAllowlistConfig(withKey(key, 1))).toThrow(
        `gcpApiAllowlist.${key}`,
      );
    },
  );

  it('keeps the safe defaults when the keys are absent', () => {
    const s = readAllowlistConfig(new ConfigReader({ gcpApiAllowlist: {} }));
    expect(s.shadowMode).toBe(true);
    expect(s.gitops.autoMergeAllowedTier).toBe(false);
    expect(s.itsm.recordSelfServiceChanges).toBe(true);
  });
});

describe('requestPageUrl', () => {
  it.each([
    [
      'https://backstage.example.com',
      'https://backstage.example.com/gcp-api-allowlist',
    ],
    [
      'https://backstage.example.com/',
      'https://backstage.example.com/gcp-api-allowlist',
    ],
    [
      'https://example.com/portal',
      'https://example.com/portal/gcp-api-allowlist',
    ],
    ['http://localhost:3000', 'http://localhost:3000/gcp-api-allowlist'],
  ])('links the page under app.baseUrl %s', (baseUrl, expected) => {
    expect(requestPageUrl(new ConfigReader({ app: { baseUrl } }))).toBe(
      expected,
    );
  });

  it.each([
    ['no app.baseUrl', {}],
    ['a non-HTTP scheme', { app: { baseUrl: 'ftp://example.com' } }],
    ['text that is not a URL', { app: { baseUrl: 'not a url' } }],
    ['a URL with a query', { app: { baseUrl: 'https://example.com/?x=1' } }],
  ])('gives no link for %s', (_name, data) => {
    expect(requestPageUrl(new ConfigReader(data))).toBeUndefined();
  });
});
