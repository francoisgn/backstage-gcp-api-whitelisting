import { mergeProjectApis } from './merge';
import { testCatalog } from './testCatalog';

const catalog = testCatalog([
  { service: 'allowed.googleapis.com', tier: 'allowed', category: 'B' },
  {
    service: 'devonly.googleapis.com',
    tier: 'allowed',
    category: 'B',
    environments: ['env-dev'],
  },
  { service: 'restricted.googleapis.com', tier: 'restricted', category: 'A' },
  { service: 'forbidden.googleapis.com', tier: 'forbidden', category: 'A' },
  { service: 'locked.googleapis.com', tier: 'locked', category: 'A' },
]);
const now = new Date('2026-12-06T12:00:00Z');
const base = {
  catalog,
  environment: 'env-prod',
  exceptions: [],
  pending: [],
  now,
  canToggle: true,
};
const row = (rows: ReturnType<typeof mergeProjectApis>, service: string) => {
  const found = rows.find(r => r.service === service);
  if (!found) throw new Error(`no row for ${service}`);
  return found;
};

describe('mergeProjectApis', () => {
  it('lists every catalog entry plus the uncataloged enabled APIs, cataloged first by category then service', () => {
    const rows = mergeProjectApis({
      ...base,
      enabledServices: ['zeta.googleapis.com', 'allowed.googleapis.com'],
    });

    expect(rows.map(r => r.service)).toEqual([
      'forbidden.googleapis.com',
      'locked.googleapis.com',
      'restricted.googleapis.com',
      'allowed.googleapis.com',
      'devonly.googleapis.com',
      'zeta.googleapis.com',
    ]);
    expect(row(rows, 'zeta.googleapis.com')).toMatchObject({
      tier: 'uncataloged',
      state: 'ENABLED',
      action: 'none',
      drift: 'UNCATALOGED_ENABLED',
    });
  });

  it.each([
    // tier, enabled, canToggle, expected action, reason
    ['allowed.googleapis.com', false, true, 'toggle', undefined],
    ['allowed.googleapis.com', true, true, 'toggle', undefined],
    ['allowed.googleapis.com', false, false, 'none', 'read-only'],
    ['restricted.googleapis.com', false, true, 'request-exception', undefined],
    ['restricted.googleapis.com', false, false, 'none', 'read-only'],
    ['restricted.googleapis.com', true, true, 'none', 'restricted'],
    ['forbidden.googleapis.com', false, true, 'none', 'forbidden'],
    ['forbidden.googleapis.com', true, true, 'none', 'forbidden'],
    ['locked.googleapis.com', true, true, 'none', 'locked'],
    ['locked.googleapis.com', false, true, 'none', 'locked'],
  ])(
    'offers for %s (enabled %s, may toggle %s) the action %s',
    (service, enabled, canToggle, action, reason) => {
      const rows = mergeProjectApis({
        ...base,
        canToggle,
        enabledServices: enabled ? [service] : [],
      });

      expect(row(rows, service).action).toBe(action);
      expect(row(rows, service).reason).toBe(reason);
      expect(row(rows, service).state).toBe(enabled ? 'ENABLED' : 'DISABLED');
    },
  );

  it('does not offer to enable an API outside its environments, but lets it be disabled', () => {
    const disabled = mergeProjectApis({ ...base, enabledServices: [] });
    const enabled = mergeProjectApis({
      ...base,
      enabledServices: ['devonly.googleapis.com'],
    });
    const inDev = mergeProjectApis({
      ...base,
      environment: 'env-dev',
      enabledServices: [],
    });

    expect(row(disabled, 'devonly.googleapis.com')).toMatchObject({
      action: 'none',
      reason: 'environment-not-allowed',
    });
    expect(row(enabled, 'devonly.googleapis.com').action).toBe('toggle');
    expect(row(inDev, 'devonly.googleapis.com').action).toBe('toggle');
  });

  it('does not offer to enable an API with environments when the project environment is unknown', () => {
    const rows = mergeProjectApis({
      ...base,
      environment: undefined,
      enabledServices: [],
    });

    expect(row(rows, 'devonly.googleapis.com').reason).toBe(
      'environment-not-allowed',
    );
    expect(row(rows, 'allowed.googleapis.com').action).toBe('toggle');
  });

  it('shows pending changes and blocks the switch while they are open', () => {
    const rows = mergeProjectApis({
      ...base,
      enabledServices: ['locked.googleapis.com', 'devonly.googleapis.com'],
      pending: [
        { service: 'allowed.googleapis.com', action: 'enable' },
        { service: 'devonly.googleapis.com', action: 'disable' },
      ],
    });

    expect(row(rows, 'allowed.googleapis.com')).toMatchObject({
      state: 'PENDING_ENABLE',
      action: 'none',
      reason: 'pending',
    });
    expect(row(rows, 'devonly.googleapis.com')).toMatchObject({
      state: 'PENDING_DISABLE',
      action: 'none',
      reason: 'pending',
    });
  });

  it('marks a restricted API with an active exception as compliant and carries the exception', () => {
    const rows = mergeProjectApis({
      ...base,
      enabledServices: ['restricted.googleapis.com'],
      exceptions: [
        {
          service: 'restricted.googleapis.com',
          expiresAt: '2027-01-01T00:00:00Z',
        },
      ],
    });

    expect(row(rows, 'restricted.googleapis.com').drift).toBeUndefined();
    expect(row(rows, 'restricted.googleapis.com').exception).toEqual({
      expiresAt: '2027-01-01T00:00:00Z',
    });
  });

  it('attaches the drift kind of each enabled API', () => {
    const rows = mergeProjectApis({
      ...base,
      enabledServices: [
        'forbidden.googleapis.com',
        'restricted.googleapis.com',
        'allowed.googleapis.com',
      ],
    });

    expect(row(rows, 'forbidden.googleapis.com').drift).toBe(
      'FORBIDDEN_ENABLED',
    );
    expect(row(rows, 'restricted.googleapis.com').drift).toBe(
      'UNAPPROVED_RESTRICTED',
    );
    expect(row(rows, 'allowed.googleapis.com').drift).toBeUndefined();
  });

  it('flags a disabled locked API as LOCKED_DISABLED drift (#29)', () => {
    const rows = mergeProjectApis({ ...base, enabledServices: [] });

    expect(row(rows, 'locked.googleapis.com').drift).toBe('LOCKED_DISABLED');
  });

  it('hints that a disabled locked API is owned by the platform baseline', () => {
    const rows = mergeProjectApis({ ...base, enabledServices: [] });

    expect(row(rows, 'locked.googleapis.com').hint).toBe('locked-disabled');
  });

  it.each([
    // environment of the project, hint expected
    ['env-prod', 'locked-disabled'],
    ['env-dev', undefined],
    [undefined, undefined],
  ])(
    'derives the locked-disabled hint from the drift finding (locked API for env-prod only, project in %s)',
    (environment, hint) => {
      const rows = mergeProjectApis({
        ...base,
        catalog: testCatalog([
          {
            service: 'prodonly.googleapis.com',
            tier: 'locked',
            environments: ['env-prod'],
          },
        ]),
        environment,
        enabledServices: [],
      });

      const locked = row(rows, 'prodonly.googleapis.com');
      expect(locked.hint).toBe(hint);
      expect(locked.drift).toBe(hint ? 'LOCKED_DISABLED' : undefined);
    },
  );

  it('gives no locked-disabled hint for an ignored service', () => {
    const rows = mergeProjectApis({
      ...base,
      enabledServices: [],
      ignoreServices: ['locked.googleapis.com'],
    });

    expect(row(rows, 'locked.googleapis.com').hint).toBeUndefined();
  });

  it('shows every enabled API as uncataloged when there is no active catalog', () => {
    const rows = mergeProjectApis({
      ...base,
      catalog: undefined,
      enabledServices: ['allowed.googleapis.com'],
    });

    expect(rows).toEqual([
      expect.objectContaining({
        service: 'allowed.googleapis.com',
        tier: 'uncataloged',
        drift: 'UNCATALOGED_ENABLED',
      }),
    ]);
  });

  it('does not flag an ignored uncataloged API as drift', () => {
    const rows = mergeProjectApis({
      ...base,
      enabledServices: ['zeta.googleapis.com'],
      ignoreServices: ['zeta.googleapis.com'],
    });

    expect(row(rows, 'zeta.googleapis.com').drift).toBeUndefined();
  });

  it('marks a pending exception request as awaiting approval without changing the live state', () => {
    const rows = mergeProjectApis({
      ...base,
      enabledServices: ['allowed.googleapis.com'],
      pending: [
        {
          service: 'restricted.googleapis.com',
          action: 'enable',
          status: 'PENDING_APPROVAL',
        },
        { service: 'allowed.googleapis.com', action: 'disable' },
      ],
    });

    expect(row(rows, 'restricted.googleapis.com')).toMatchObject({
      state: 'DISABLED',
      action: 'none',
      reason: 'pending',
      pendingStatus: 'PENDING_APPROVAL',
    });
    expect(row(rows, 'allowed.googleapis.com')).toMatchObject({
      state: 'PENDING_DISABLE',
      pendingStatus: 'MR_OPEN',
    });
    expect(row(rows, 'devonly.googleapis.com').pendingStatus).toBeUndefined();
  });

  it('offers no action for a tier it does not know, never a switch', () => {
    const known = testCatalog([
      { service: 'new.googleapis.com', tier: 'allowed' },
    ]);
    // A catalog loaded by a newer version, or a corrupted cache: the tier is not one this engine knows.
    const future = {
      ...known,
      entries: known.entries.map(e => ({
        ...e,
        tier: 'experimental' as never,
      })),
    };
    for (const enabled of [[], ['new.googleapis.com']]) {
      const [merged] = mergeProjectApis({
        enabledServices: enabled,
        catalog: future,
        environment: 'dev',
        exceptions: [],
        pending: [],
        now: new Date('2026-12-06T10:00:00Z'),
        canToggle: true,
      });
      expect(merged).toMatchObject({
        action: 'none',
        reason: 'unknown-tier',
      });
    }
  });
});
