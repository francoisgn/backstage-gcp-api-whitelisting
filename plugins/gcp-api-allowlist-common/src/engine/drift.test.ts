import { classifyDrift } from './drift';
import { testCatalog } from './testCatalog';

const catalog = testCatalog([
  { service: 'allowed.googleapis.com', tier: 'allowed' },
  { service: 'restricted.googleapis.com', tier: 'restricted' },
  { service: 'forbidden.googleapis.com', tier: 'forbidden' },
  { service: 'locked.googleapis.com', tier: 'locked' },
]);
const now = new Date('2026-12-06T12:00:00Z');

describe('classifyDrift', () => {
  it.each([
    ['allowed.googleapis.com', []],
    ['locked.googleapis.com', []],
    ['forbidden.googleapis.com', [['FORBIDDEN_ENABLED', 'critical']]],
    ['restricted.googleapis.com', [['UNAPPROVED_RESTRICTED', 'warning']]],
    ['other.googleapis.com', [['UNCATALOGED_ENABLED', 'info']]],
  ])('classifies enabled %s', (service, expected) => {
    const findings = classifyDrift({
      enabledServices: [service],
      catalog,
      exceptions: [],
      now,
    });

    expect(findings.map(f => [f.kind, f.severity])).toEqual(expected);
    findings.forEach(f => expect(f.service).toBe(service));
  });

  it('reports nothing for disabled APIs, whatever their tier (a disabled locked API included, ADR 0004)', () => {
    expect(
      classifyDrift({ enabledServices: [], catalog, exceptions: [], now }),
    ).toEqual([]);
  });

  it.each([
    ['without expiry', undefined, []],
    ['expiring later', '2026-12-31T00:00:00Z', []],
    ['expired', '2026-12-01T00:00:00Z', [['UNAPPROVED_RESTRICTED', 'warning']]],
    [
      'expiring exactly now',
      '2026-12-06T12:00:00Z',
      [['UNAPPROVED_RESTRICTED', 'warning']],
    ],
  ])(
    'counts an exception %s on a restricted API',
    (_name, expiresAt, expected) => {
      const findings = classifyDrift({
        enabledServices: ['restricted.googleapis.com'],
        catalog,
        exceptions: [{ service: 'restricted.googleapis.com', expiresAt }],
        now,
      });

      expect(findings.map(f => [f.kind, f.severity])).toEqual(expected);
    },
  );

  it('never lets an exception clear a forbidden API', () => {
    const findings = classifyDrift({
      enabledServices: ['forbidden.googleapis.com'],
      catalog,
      exceptions: [{ service: 'forbidden.googleapis.com' }],
      now,
    });

    expect(findings.map(f => f.kind)).toEqual(['FORBIDDEN_ENABLED']);
  });

  it('skips ignored services, compared case-insensitively', () => {
    const findings = classifyDrift({
      enabledServices: ['other.googleapis.com', 'forbidden.googleapis.com'],
      catalog,
      exceptions: [],
      now,
      ignoreServices: ['Other.googleapis.com', 'forbidden.googleapis.com'],
    });

    expect(findings).toEqual([]);
  });

  it('treats every enabled API as uncataloged when there is no catalog', () => {
    const findings = classifyDrift({
      enabledServices: ['allowed.googleapis.com'],
      exceptions: [],
      now,
    });

    expect(findings.map(f => f.kind)).toEqual(['UNCATALOGED_ENABLED']);
  });

  it('sorts by severity then service, and ignores duplicates in the live list', () => {
    const findings = classifyDrift({
      enabledServices: [
        'zz.googleapis.com',
        'restricted.googleapis.com',
        'aa.googleapis.com',
        'forbidden.googleapis.com',
        'aa.googleapis.com',
      ],
      catalog,
      exceptions: [],
      now,
    });

    expect(findings.map(f => f.service)).toEqual([
      'forbidden.googleapis.com',
      'restricted.googleapis.com',
      'aa.googleapis.com',
      'zz.googleapis.com',
    ]);
  });
});
