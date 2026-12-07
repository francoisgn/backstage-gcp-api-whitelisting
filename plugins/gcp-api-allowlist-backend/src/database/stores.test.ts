import type { Knex } from 'knex';
import { testCatalog } from './testFixtures';
import { migrateDatabase } from './migrations';
import { createStores, Stores } from './stores';
import { createTestDatabase, describeWithPostgres } from './testDatabase';
import { mockServices } from '@backstage/backend-test-utils';
import { createSimulatedGitOpsProvider } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import { createHistoryTracker } from '../changes/history';
import { createDatabaseLedger } from '../changes/ledger';
import { AUDIT_LOG_TABLE } from './migrations';

describeWithPostgres('database (PostgreSQL 16)', () => {
  let knex: Knex;
  let drop: () => Promise<void>;
  let stores: Stores;
  const now = new Date('2026-12-06T10:00:00Z');

  beforeAll(async () => {
    ({ knex, drop } = await createTestDatabase());
    await migrateDatabase(knex);
    stores = createStores(knex);
  });
  afterAll(async () => drop());

  it('creates every table, and a second migration run is a no-op', async () => {
    await migrateDatabase(knex);
    for (const table of [
      'api_catalog_cache',
      'api_catalog_state',
      'api_change_requests',
      'api_exceptions',
      'api_drift_findings',
      'api_job_runs',
      'api_audit_log',
    ]) {
      expect(await knex.schema.hasTable(table)).toBe(true);
    }
  });

  it('saves the active catalog and reads it back after a restart', async () => {
    const catalog = testCatalog();
    await stores.catalog.saveActive(catalog, 'abc123', now);
    await stores.catalog.recordAttempt({
      at: now,
      commitSha: 'def456',
      status: 'kept-last-known-good',
      issues: [{ code: 'schema', path: '/apis/0/tier', message: 'bad' }],
      warnings: [],
    });

    const reloaded = await createStores(knex).catalog.loadActive();

    expect(reloaded?.catalog).toEqual(catalog);
    expect(reloaded?.commitSha).toBe('abc123');
    expect(reloaded?.syncedAt.toISOString()).toBe(now.toISOString());
    expect((await stores.catalog.lastAttempt())?.issues).toHaveLength(1);
  });

  it('reads the active version (commit, sync time, last attempt) in one cheap query', async () => {
    expect(await stores.catalog.version()).toEqual({
      commitSha: 'abc123',
      syncedAt: now,
      attemptAt: now,
    });
  });

  it('replaces the cached entries on the next save', async () => {
    const smaller = testCatalog(1);
    await stores.catalog.saveActive(smaller, 'abc124', now);

    expect((await stores.catalog.loadActive())?.catalog.entries).toHaveLength(
      1,
    );
  });

  it('stores change requests, lists them newest first and finds open ones', async () => {
    const first = await stores.changes.create({
      projectId: 'PROJECT_A',
      environment: 'ENV_A',
      actorEmail: 'user@example.com',
      kind: 'SELF_SERVICE',
      apisToEnable: ['a.googleapis.com'],
      apisToDisable: [],
      justification: 'need it',
      status: 'MR_OPEN',
      now,
    });
    await stores.changes.update(first.id, {
      mrUrl: 'https://git.example.com/mr/1',
      branch: 'backstage/api-allowlist/PROJECT_A/abc',
      itsmTicketKey: 'SIM-1',
      mrId: '1',
      now: new Date('2026-12-06T10:01:00Z'),
    });
    await stores.changes.create({
      projectId: 'PROJECT_A',
      actorEmail: 'user@example.com',
      kind: 'SELF_SERVICE',
      apisToEnable: [],
      apisToDisable: ['b.googleapis.com'],
      status: 'FAILED',
      now: new Date('2026-12-06T11:00:00Z'),
    });

    const history = await stores.changes.listByProject('PROJECT_A');
    expect(history.map(h => h.status)).toEqual(['FAILED', 'MR_OPEN']);
    expect(history[1]).toMatchObject({
      apisToEnable: ['a.googleapis.com'],
      mrUrl: 'https://git.example.com/mr/1',
      itsmTicketKey: 'SIM-1',
      mrId: '1',
      environment: 'ENV_A',
    });
    expect((await stores.changes.listOpen('PROJECT_A')).map(c => c.id)).toEqual(
      [first.id],
    );
  });

  it('updates a status only from the status the writer read, and says whether a row changed', async () => {
    const row = await stores.changes.create({
      projectId: 'PROJECT_GUARD',
      actorEmail: 'user@example.com',
      kind: 'SELF_SERVICE',
      apisToEnable: ['a.googleapis.com'],
      apisToDisable: [],
      status: 'APPLIED',
      now,
    });

    // A reader that still saw MR_OPEN must not write MERGED over APPLIED.
    expect(
      await stores.changes.update(
        row.id,
        { status: 'MERGED', now },
        { fromStatus: 'MR_OPEN' },
      ),
    ).toBe(false);
    expect(
      (await stores.changes.listByProject('PROJECT_GUARD'))[0].status,
    ).toBe('APPLIED');
    expect(
      await stores.changes.update(
        row.id,
        { pipelineUrl: 'https://git.example.com/p/1', now },
        { fromStatus: 'APPLIED' },
      ),
    ).toBe(true);
  });

  it('two concurrent history reads store one transition and one audit entry', async () => {
    const created = await stores.changes.create({
      projectId: 'PROJECT_RACE',
      actorEmail: 'user@example.com',
      kind: 'SELF_SERVICE',
      apisToEnable: ['a.googleapis.com'],
      apisToDisable: [],
      status: 'MR_OPEN',
      now,
    });
    await stores.changes.update(created.id, {
      mrId: '7',
      branch: 'backstage/api-allowlist/PROJECT_RACE/abc',
      now,
    });
    // Both reads ask the provider before either stores what it observed.
    let arrived = 0;
    let release!: () => void;
    const bothAsked = new Promise<void>(resolve => {
      release = resolve;
    });
    const tracker = createHistoryTracker({
      changes: stores.changes,
      ledger: createDatabaseLedger(knex, AUDIT_LOG_TABLE),
      gitops: {
        ...createSimulatedGitOpsProvider(),
        getChangeRequestState: async () => {
          arrived += 1;
          if (arrived === 2) release();
          await bothAsked;
          return 'merged' as const;
        },
        getPipelineStatus: async () => ({ state: 'unknown' as const }),
      },
      repository: 'infra/gcp-projects',
      logger: mockServices.logger.mock(),
      now: () => now,
    });

    await Promise.all([
      tracker.list('PROJECT_RACE', 50),
      tracker.list('PROJECT_RACE', 50),
    ]);

    const tracked = await knex(AUDIT_LOG_TABLE).where({
      action: 'gcp-api-allowlist.change.tracked',
      target: 'PROJECT_RACE',
    });
    expect(tracked).toHaveLength(1);
    expect((await stores.changes.listByProject('PROJECT_RACE'))[0].status).toBe(
      'MERGED',
    );
  });

  it('counts the earlier attempts of a branch: itself and its -n suffixes, nothing else (#35 review, finding 2)', async () => {
    const make = async (branch: string, projectId = 'PROJECT_B') => {
      const row = await stores.changes.create({
        projectId,
        actorEmail: 'user@example.com',
        kind: 'SELF_SERVICE',
        apisToEnable: ['a.googleapis.com'],
        apisToDisable: [],
        status: 'REJECTED',
        now,
      });
      await stores.changes.update(row.id, { branch, now });
    };
    await make('p/PROJECT_B/abc_1');
    await make('p/PROJECT_B/abc_1-2');
    await make('p/PROJECT_B/abcx1');
    await make('p/PROJECT_B/abc_1-2x');
    await make('p/PROJECT_B/abc_1', 'PROJECT_C');

    expect(
      await stores.changes.countBranchAttempts(
        'PROJECT_B',
        'p/PROJECT_B/abc_1',
      ),
    ).toBe(2);
    expect(
      await stores.changes.countBranchAttempts('PROJECT_B', 'p/PROJECT_B/zzz'),
    ).toBe(0);
  });

  it('returns only the active exceptions of a project', async () => {
    await stores.exceptions.create({
      projectId: 'PROJECT_A',
      service: 'r.googleapis.com',
      approvedBy: 'admin@example.com',
      reason: 'ok',
      expiresAt: new Date('2026-12-31T00:00:00Z'),
      now,
    });
    await stores.exceptions.create({
      projectId: 'PROJECT_A',
      service: 'old.googleapis.com',
      approvedBy: 'admin@example.com',
      reason: 'ok',
      expiresAt: new Date('2026-12-01T00:00:00Z'),
      now,
    });

    expect(await stores.exceptions.listActive('PROJECT_A', now)).toEqual([
      { service: 'r.googleapis.com', expiresAt: '2026-12-31T00:00:00.000Z' },
    ]);
  });

  it('records job runs', async () => {
    const id = await stores.jobs.start('catalog-sync', now);
    await stores.jobs.finish(id, 'ok', { commitSha: 'abc' }, now);

    expect(await stores.jobs.last('catalog-sync')).toMatchObject({
      job: 'catalog-sync',
      outcome: 'ok',
    });
  });
});
