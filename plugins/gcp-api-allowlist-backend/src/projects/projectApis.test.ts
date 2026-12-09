import {
  createSimulatedProjectAccessResolver,
  createSimulatedServiceUsageClient,
  ServiceUsageClient,
} from '@gcp-backstage/backstage-plugin-gcp-core-node';
import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { LoadedCatalog } from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import { testCatalog } from '../database/testFixtures';
import { createProjectApiReader } from './projectApis';

const PROJECT_A = 'proj-a';
const PROJECT_B = 'proj-b';
const PROJECT_HIDDEN = 'proj-hidden';

const USER = { email: 'dev@example.com', userGroups: ['team-a@example.com'] };
const NOW = new Date('2026-12-06T10:00:00Z');

const projects = createSimulatedProjectAccessResolver({
  everyoneReads: false,
  projects: [
    {
      projectId: PROJECT_A,
      displayName: 'Project A',
      environment: 'dev',
      labels: {},
      grants: [{ principal: 'team-a@example.com', level: 'configure' }],
    },
    {
      projectId: PROJECT_B,
      displayName: 'Project B',
      environment: 'prod',
      labels: {},
      grants: [{ principal: 'team-a@example.com', level: 'read' }],
    },
    {
      projectId: PROJECT_HIDDEN,
      displayName: 'Hidden',
      labels: {},
      grants: [{ principal: 'other@example.com', level: 'admin' }],
    },
  ],
});

function reader(
  overrides: Partial<{
    serviceUsage: ServiceUsageClient;
    pending: Record<
      string,
      {
        apisToEnable: string[];
        apisToDisable: string[];
        status?: 'PENDING_APPROVAL' | 'MR_OPEN';
      }[]
    >;
    catalog: LoadedCatalog;
  }> = {},
) {
  return createProjectApiReader({
    projects,
    serviceUsage:
      overrides.serviceUsage ??
      createSimulatedServiceUsageClient({
        [PROJECT_A]: ['allowed.googleapis.com'],
        [PROJECT_B]: ['allowed.googleapis.com'],
      }),
    catalog: () => overrides.catalog ?? testCatalog(),
    openChanges: async id => overrides.pending?.[id] ?? [],
    activeExceptions: async () => [],
    ignoreServices: [],
    now: () => NOW,
  });
}

describe('createProjectApiReader', () => {
  it('lists only the projects the user can read, sorted by id', async () => {
    const list = await reader().listProjects(USER);
    expect(list.map(p => [p.projectId, p.accessLevel])).toEqual([
      [PROJECT_A, 'configure'],
      [PROJECT_B, 'read'],
    ]);
  });

  it('answers NOT_FOUND for a project outside the user scope (no existence leak)', async () => {
    await expect(
      reader().getProjectApis(USER, PROJECT_HIDDEN, { mayToggle: true }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      reader().getProjectApis(USER, 'does-not-exist', { mayToggle: true }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('offers toggles only with configure access and the toggle permission', async () => {
    const r = reader();
    const a = await r.getProjectApis(USER, PROJECT_A, { mayToggle: true });
    const aNoPerm = await r.getProjectApis(USER, PROJECT_A, {
      mayToggle: false,
    });
    const b = await r.getProjectApis(USER, PROJECT_B, { mayToggle: true });

    expect(a.status).toBe('ok');
    expect(a.canToggle).toBe(true);
    expect(aNoPerm.canToggle).toBe(false);
    expect(b.canToggle).toBe(false);
    if (b.status !== 'ok') throw new Error('expected ok');
    expect(b.rows.every(row => row.action !== 'toggle')).toBe(true);
  });

  it('returns every enabled service the client lists (250 services)', async () => {
    const many = Array.from(
      { length: 250 },
      (_, i) => `svc${String(i).padStart(3, '0')}.googleapis.com`,
    );
    const result = await reader({
      serviceUsage: createSimulatedServiceUsageClient({ [PROJECT_A]: many }),
    }).getProjectApis(USER, PROJECT_A, { mayToggle: true });
    if (result.status !== 'ok') throw new Error('expected ok');
    expect(
      result.rows.filter(row => row.state === 'ENABLED').length,
    ).toBeGreaterThanOrEqual(250);
  });

  it('marks the project unreadable on a permission error, with the permission to grant', async () => {
    const denied: ServiceUsageClient = {
      ...createSimulatedServiceUsageClient(),
      listEnabledServices: async () => {
        throw new GcpCoreError(
          'FORBIDDEN',
          'serviceusage list: permission denied',
        );
      },
    };
    const result = await reader({ serviceUsage: denied }).getProjectApis(
      USER,
      PROJECT_A,
      { mayToggle: true },
    );
    expect(result).toMatchObject({
      status: 'unreadable',
      missingPermission: 'serviceusage.services.list',
      canToggle: false,
    });
  });

  it('rethrows other upstream errors', async () => {
    const down: ServiceUsageClient = {
      ...createSimulatedServiceUsageClient(),
      listEnabledServices: async () => {
        throw new GcpCoreError('UPSTREAM_UNAVAILABLE', 'unavailable');
      },
    };
    await expect(
      reader({ serviceUsage: down }).getProjectApis(USER, PROJECT_A, {
        mayToggle: true,
      }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
  });

  it('shows open change requests as pending', async () => {
    const result = await reader({
      pending: {
        [PROJECT_A]: [
          {
            apisToEnable: ['restricted.googleapis.com'],
            apisToDisable: ['allowed.googleapis.com'],
          },
        ],
      },
    }).getProjectApis(USER, PROJECT_A, { mayToggle: true });
    if (result.status !== 'ok') throw new Error('expected ok');
    const states = Object.fromEntries(
      result.rows.map(row => [row.service, row.state]),
    );
    expect(states['allowed.googleapis.com']).toBe('PENDING_DISABLE');
    expect(states['restricted.googleapis.com']).toBe('PENDING_ENABLE');
  });

  it('shows an exception request awaiting approval without changing the live state', async () => {
    const result = await reader({
      pending: {
        [PROJECT_A]: [
          {
            apisToEnable: ['restricted.googleapis.com'],
            apisToDisable: [],
            status: 'PENDING_APPROVAL',
          },
        ],
      },
    }).getProjectApis(USER, PROJECT_A, { mayToggle: true });
    if (result.status !== 'ok') throw new Error('expected ok');
    expect(
      result.rows.find(r => r.service === 'restricted.googleapis.com'),
    ).toMatchObject({
      state: 'DISABLED',
      reason: 'pending',
      pendingStatus: 'PENDING_APPROVAL',
    });
  });

  it('summarises each project for the selector: enabled, drift and pending counts', async () => {
    const usage = createSimulatedServiceUsageClient({
      [PROJECT_A]: ['allowed.googleapis.com', 'forbidden.googleapis.com'],
    });
    const failing: ServiceUsageClient = {
      ...usage,
      listEnabledServices: async id => {
        if (id === PROJECT_B) throw new GcpCoreError('FORBIDDEN', 'denied');
        return usage.listEnabledServices(id);
      },
    };
    const items = await reader({
      serviceUsage: failing,
      pending: {
        [PROJECT_A]: [
          { apisToEnable: ['a.googleapis.com'], apisToDisable: [] },
        ],
      },
    }).listProjectSummaries(USER);

    expect(items.map(i => [i.projectId, i.summary])).toEqual([
      [
        PROJECT_A,
        // Drift: forbidden enabled, and the catalog's locked API disabled (#29).
        { status: 'ok', enabledCount: 2, driftCount: 2, pendingCount: 1 },
      ],
      [PROJECT_B, { status: 'unreadable' }],
    ]);
    expect(items[0]).toMatchObject({
      displayName: 'Project A',
      environment: 'dev',
      accessLevel: 'configure',
    });
  });

  it('counts a disabled locked API as drift only in the environments it applies to (#29)', async () => {
    const catalog: LoadedCatalog = {
      name: 'test',
      countsByTier: { allowed: 0, restricted: 0, forbidden: 0, locked: 1 },
      entries: [
        {
          service: 'logging.googleapis.com',
          displayName: 'Logging',
          category: 'Ops',
          tier: 'locked',
          environments: ['dev'],
        },
      ],
    };
    const items = await reader({ catalog }).listProjectSummaries(USER);

    // Both projects run the uncataloged allowed.googleapis.com; only dev also misses the locked API.
    expect(items.map(i => [i.projectId, i.summary])).toEqual([
      [PROJECT_A, expect.objectContaining({ status: 'ok', driftCount: 2 })],
      [PROJECT_B, expect.objectContaining({ status: 'ok', driftCount: 1 })],
    ]);
  });

  it('summarises at most maxProjects projects and marks the others skipped', async () => {
    const items = await reader().listProjectSummaries(USER, {
      maxProjects: 1,
    });
    expect(items.map(i => i.summary?.status)).toEqual(['ok', 'skipped']);
  });

  it('marks a project whose summary fails for another reason as error, without failing the list', async () => {
    const usage = createSimulatedServiceUsageClient({});
    const down: ServiceUsageClient = {
      ...usage,
      listEnabledServices: async () => {
        throw new GcpCoreError('UPSTREAM_UNAVAILABLE', 'down');
      },
    };
    const items = await reader({ serviceUsage: down }).listProjectSummaries(
      USER,
    );
    expect(items.map(i => i.summary)).toEqual([
      { status: 'error' },
      { status: 'error' },
    ]);
  });
});
