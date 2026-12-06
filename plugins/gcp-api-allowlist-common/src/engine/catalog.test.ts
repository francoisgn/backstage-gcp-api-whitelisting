import { loadCatalog, parseCatalog } from './catalog';

const header = `apiVersion: gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1
kind: ApiAllowlistCatalog
metadata:
  name: test
`;
const entry = (service: string, tier = 'allowed', extra = '') =>
  `  - service: ${service}
    displayName: ${service}
    category: Examples
    tier: ${tier}
${extra}`;

const valid = `${header}apis:
${entry('b.googleapis.com', 'restricted')}${entry(
  'a.googleapis.com',
  'allowed',
  '    dependencies: [b.googleapis.com]\n',
)}${entry('c.googleapis.com', 'locked')}`;

describe('parseCatalog', () => {
  it('returns the entries sorted by service with counts per tier', () => {
    const result = parseCatalog(valid);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.catalog.entries.map(e => e.service)).toEqual([
      'a.googleapis.com',
      'b.googleapis.com',
      'c.googleapis.com',
    ]);
    expect(result.catalog.countsByTier).toEqual({
      allowed: 1,
      restricted: 1,
      forbidden: 0,
      locked: 1,
    });
    expect(result.catalog.name).toBe('test');
    expect(result.warnings).toEqual([]);
  });

  it('reports a YAML syntax error with its line and column', () => {
    const result = parseCatalog(`${header}apis: [\n  - oops`);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues[0].code).toBe('yaml-syntax');
    expect(result.issues[0].line).toBeGreaterThan(0);
  });

  it('reports a document with several YAML documents as a syntax error', () => {
    const result = parseCatalog(`${header}apis: []\n---\n${header}apis: []\n`);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map(i => i.code)).toContain('yaml-syntax');
  });

  it('reports schema violations by JSON pointer, without the value', () => {
    const result = parseCatalog(
      `${header}apis:\n${entry('a.googleapis.com', 'super-secret-tier')}`,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      expect.objectContaining({ code: 'schema', path: '/apis/0/tier' }),
    ]);
    expect(JSON.stringify(result.issues)).not.toContain('super-secret-tier');
  });

  it('reports an empty document as a schema issue at the root', () => {
    const result = parseCatalog('');

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues[0]).toEqual(
      expect.objectContaining({ code: 'schema', path: '' }),
    );
  });

  it('reports a service listed twice', () => {
    const result = parseCatalog(
      `${header}apis:\n${entry('a.googleapis.com')}${entry(
        'a.googleapis.com',
        'forbidden',
      )}`,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'duplicate-service',
        path: '/apis/1/service',
      }),
    ]);
  });

  it('reports a dependency that is not a service of the catalog', () => {
    const result = parseCatalog(
      `${header}apis:\n${entry(
        'a.googleapis.com',
        'allowed',
        '    dependencies: [missing.googleapis.com]\n',
      )}`,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'unknown-dependency',
        path: '/apis/0/dependencies/0',
      }),
    ]);
  });

  it.each([
    [
      'the removed apiVersion',
      'gcp-api-whitelist.backstage.io/v1',
      'ApiAllowlistCatalog',
      '/apiVersion',
      'gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1',
    ],
    [
      'the removed kind',
      'gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1',
      'ApiWhitelistCatalog',
      '/kind',
      'ApiAllowlistCatalog',
    ],
    [
      'the previous provisional apiVersion',
      'gcp-api-allowlist.backstage.io/v1',
      'ApiAllowlistCatalog',
      '/apiVersion',
      'gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1',
    ],
  ])(
    'rejects %s with an error that names the expected value (no alias, #30)',
    (_name, apiVersion, kind, path, expected) => {
      const result = parseCatalog(
        `apiVersion: ${apiVersion}
kind: ${kind}
metadata:
  name: legacy
apis: []
`,
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.issues).toEqual([
        { code: 'schema', path, message: expect.stringContaining(expected) },
      ]);
    },
  );

  it('is pure: the same text gives deep-equal results', () => {
    expect(parseCatalog(valid)).toEqual(parseCatalog(valid));
  });
});

describe('loadCatalog', () => {
  const previous = parseCatalog(valid);
  if (!previous.ok) throw new Error('fixture must be valid');

  it('activates a valid catalog', () => {
    const result = loadCatalog(valid);

    expect(result.status).toBe('ok');
    expect(result.active?.entries).toHaveLength(3);
    expect(result.issues).toEqual([]);
  });

  it('keeps the last known good catalog when the new text is invalid', () => {
    const result = loadCatalog('apis: [', previous.catalog);

    expect(result.status).toBe('kept-last-known-good');
    expect(result.active).toBe(previous.catalog);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('has no active catalog when the first text is invalid', () => {
    const result = loadCatalog('apis: [');

    expect(result.status).toBe('invalid');
    expect(result.active).toBeUndefined();
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('keeps the last known good catalog when the new text uses a removed name', () => {
    const result = loadCatalog(
      `apiVersion: gcp-api-whitelist.backstage.io/v1
kind: ApiAllowlistCatalog
metadata:
  name: legacy
apis: []
`,
      previous.catalog,
    );

    expect(result.status).toBe('kept-last-known-good');
    expect(result.active).toBe(previous.catalog);
  });
});
