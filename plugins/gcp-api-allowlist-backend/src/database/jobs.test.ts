import type { Knex } from 'knex';
import { runLockedJob } from './jobs';
import { migrateDatabase } from './migrations';
import { createStores, Stores } from './stores';
import { createTestDatabase, describeWithPostgres } from './testDatabase';

describeWithPostgres('runLockedJob (PostgreSQL 16)', () => {
  let knex: Knex;
  let drop: () => Promise<void>;
  let stores: Stores;

  beforeAll(async () => {
    ({ knex, drop } = await createTestDatabase());
    await migrateDatabase(knex);
    stores = createStores(knex);
  });
  afterAll(async () => drop());

  it('runs one job at a time across callers and records each run', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    const first = runLockedJob({
      knex,
      jobs: stores.jobs,
      job: 'catalog-sync',
      run: async () => {
        await gate;
        return { outcome: 'ok', details: { n: 1 } };
      },
    });
    // Let the first caller take the lock.
    await new Promise(r => setTimeout(r, 200));

    const second = await runLockedJob({
      knex,
      jobs: stores.jobs,
      job: 'catalog-sync',
      run: async () => ({ outcome: 'ok', details: {} }),
    });
    release();

    expect(second).toEqual({ status: 'already-running' });
    expect(await first).toEqual({
      status: 'ran',
      outcome: 'ok',
      details: { n: 1 },
    });
    expect(await stores.jobs.last('catalog-sync')).toMatchObject({
      outcome: 'ok',
      details: { n: 1 },
    });
  });

  it('records a failed run and rethrows nothing', async () => {
    const result = await runLockedJob({
      knex,
      jobs: stores.jobs,
      job: 'drift-scan',
      run: async () => {
        throw new Error('boom');
      },
    });

    expect(result).toEqual({ status: 'ran', outcome: 'failed', details: {} });
    expect((await stores.jobs.last('drift-scan'))?.outcome).toBe('failed');
  });
});
