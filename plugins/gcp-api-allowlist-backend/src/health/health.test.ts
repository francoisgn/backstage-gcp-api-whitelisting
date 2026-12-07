import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { resolverFromLister } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import type { CatalogSnapshot } from '../catalog/catalogSync';
import { createHealthState, healthReport } from './health';

const at = new Date('2026-12-06T10:00:00Z');
const catalog = { entries: [] } as unknown as CatalogSnapshot['catalog'];
const okCatalog: CatalogSnapshot = {
  catalog,
  syncedAt: at,
  lastAttempt: { at, status: 'ok', issues: [], warnings: [] },
};
const modes = { serviceUsage: 'simulated', gitops: 'simulated' };

describe('healthReport', () => {
  it('is ok when the database, the catalog and the resolver are fine', () => {
    expect(
      healthReport({
        database: 'ok',
        resolver: 'ok',
        catalog: okCatalog,
        shadowMode: true,
        modes,
      }),
    ).toEqual({
      status: 'ok',
      shadowMode: true,
      modes,
      checks: { database: 'ok', catalog: 'ok', resolver: 'ok' },
    });
  });

  it('is degraded when the database was unreachable at start', () => {
    const report = healthReport({
      database: 'unreachable',
      shadowMode: true,
      modes,
    });
    expect(report.status).toBe('degraded');
    expect(report.checks.database).toBe('unreachable');
  });

  it('is degraded when no catalog was ever loaded', () => {
    const report = healthReport({
      database: 'ok',
      resolver: 'ok',
      catalog: {},
      shadowMode: false,
      modes,
    });
    expect(report.status).toBe('degraded');
    expect(report.checks.catalog).toBe('missing');
  });

  it.each(['kept-last-known-good', 'invalid', 'source-error'] as const)(
    'is degraded with a stale catalog when the last sync ended %s',
    status => {
      const report = healthReport({
        database: 'ok',
        resolver: 'ok',
        catalog: {
          ...okCatalog,
          lastAttempt: { at, status, issues: [], warnings: [] },
        },
        shadowMode: true,
        modes,
      });
      expect(report.status).toBe('degraded');
      expect(report.checks.catalog).toBe('stale');
    },
  );

  it('is degraded while the last project resolver call failed', () => {
    const report = healthReport({
      database: 'ok',
      resolver: 'failing',
      catalog: okCatalog,
      shadowMode: true,
      modes,
    });
    expect(report.status).toBe('degraded');
    expect(report.checks.resolver).toBe('failing');
  });

  it('reports an untried resolver as unknown without degrading', () => {
    const report = healthReport({
      database: 'ok',
      catalog: okCatalog,
      shadowMode: true,
      modes,
    });
    expect(report.status).toBe('ok');
    expect(report.checks.resolver).toBe('unknown');
  });
});

describe('createHealthState', () => {
  it('tracks the last outcome of the resolver, and the error still reaches the caller', async () => {
    let fail = true;
    const state = createHealthState();
    const resolver = state.trackResolver(
      resolverFromLister('test', async () => {
        if (fail) throw new GcpCoreError('UPSTREAM_UNAVAILABLE', 'down');
        return [];
      }),
    );
    expect(state.resolver()).toBeUndefined();

    await expect(
      resolver.listUserProjects('a@example.com', [], 'read'),
    ).rejects.toThrow('down');
    expect(state.resolver()).toBe('failing');

    fail = false;
    await resolver.checkProjectAccess('a@example.com', [], 'p', 'read');
    expect(state.resolver()).toBe('ok');
    expect(resolver.id).toBe('test');
  });
});
