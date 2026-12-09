import { classifyDrift } from './drift';
import { testCatalog } from './testCatalog';

const catalog = testCatalog([
  { service: 'allowed.googleapis.com', tier: 'allowed' },
  { service: 'restricted.googleapis.com', tier: 'restricted' },
  { service: 'forbidden.googleapis.com', tier: 'forbidden' },
  { service: 'locked.googleapis.com', tier: 'locked' },
]);
const now = new Date('2026-12-06T12:00:00Z');
// Enabled in the tests about other kinds, so that the locked API of the shared catalog does not drift.
const LOCKED_ON = 'locked.googleapis.com';

describe('classifyDrift', () => {
  it.each([
    ['allowed.googleapis.com', []],
    ['locked.googleapis.com', []],
    ['forbidden.googleapis.com', [['FORBIDDEN_ENABLED', 'critical']]],
    ['restricted.googleapis.com', [['UNAPPROVED_RESTRICTED', 'warning']]],
    ['other.googleapis.com', [['UNCATALOGED_ENABLED', 'info']]],
  ])('classifies enabled %s', (service, expected) => {
    const findings = classifyDrift({
      enabledServices: [service, LOCKED_ON],
      catalog,
      exceptions: [],
      now,
    });

    expect(findings.map(f => [f.kind, f.severity])).toEqual(expected);
    findings.forEach(f => expect(f.service).toBe(service));
  });

  it('reports a disabled locked API as LOCKED_DISABLED (warning), and no other disabled API (operator decision #29)', () => {
    expect(
      classifyDrift({ enabledServices: [], catalog, exceptions: [], now }),
    ).toEqual([
      {
        service: 'locked.googleapis.com',
        kind: 'LOCKED_DISABLED',
        severity: 'warning',
      },
    ]);
  });

  it('matches a locked API case-insensitively and does not report it when enabled', () => {
    expect(
      classifyDrift({
        enabledServices: ['Locked.googleapis.com'],
        catalog,
        exceptions: [],
        now,
      }),
    ).toEqual([]);
  });

  it('never reports an ignored locked API', () => {
    expect(
      classifyDrift({
        enabledServices: [],
        catalog,
        exceptions: [],
        now,
        ignoreServices: ['LOCKED.googleapis.com'],
      }),
    ).toEqual([]);
  });

  it.each([
    ['the project environment is listed', 'prod', 1],
    ['the project environment is not listed', 'dev', 0],
    ['the project environment is unknown', undefined, 0],
  ])(
    'reports a disabled locked API restricted to some environments only when %s',
    (_name, environment, count) => {
      const findings = classifyDrift({
        enabledServices: [],
        catalog: testCatalog([
          {
            service: 'locked.googleapis.com',
            tier: 'locked',
            environments: ['prod'],
          },
        ]),
        exceptions: [],
        now,
        environment,
      });

      expect(findings).toHaveLength(count);
    },
  );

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
        enabledServices: [LOCKED_ON, 'restricted.googleapis.com'],
        catalog,
        exceptions: [{ service: 'restricted.googleapis.com', expiresAt }],
        now,
      });

      expect(findings.map(f => [f.kind, f.severity])).toEqual(expected);
    },
  );

  it('never lets an exception clear a forbidden API', () => {
    const findings = classifyDrift({
      enabledServices: [LOCKED_ON, 'forbidden.googleapis.com'],
      catalog,
      exceptions: [{ service: 'forbidden.googleapis.com' }],
      now,
    });

    expect(findings.map(f => f.kind)).toEqual(['FORBIDDEN_ENABLED']);
  });

  it('skips ignored services, compared case-insensitively', () => {
    const findings = classifyDrift({
      enabledServices: [
        LOCKED_ON,
        'other.googleapis.com',
        'forbidden.googleapis.com',
      ],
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
      'locked.googleapis.com',
      'restricted.googleapis.com',
      'aa.googleapis.com',
      'zz.googleapis.com',
    ]);
  });
});
