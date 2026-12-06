import knexFactory, { Knex } from 'knex';

// Store tests run against a real PostgreSQL 16 (SUITE.md §3): set GCP_API_ALLOWLIST_TEST_PG to a connection URL of
// a server where the user may create databases (CI: a service container; locally: a throwaway cluster, see the
// backend README). Each test file gets its own database, dropped at the end. Without the variable the suites are
// skipped and say so.
export const TEST_PG_URL = process.env.GCP_API_ALLOWLIST_TEST_PG;

export const describeWithPostgres = TEST_PG_URL ? describe : describe.skip;

if (!TEST_PG_URL) {
  // eslint-disable-next-line no-console
  console.warn(
    'GCP_API_ALLOWLIST_TEST_PG is not set: PostgreSQL store tests are SKIPPED (not green)',
  );
}

export async function createTestDatabase(): Promise<{
  knex: Knex;
  drop: () => Promise<void>;
}> {
  const name = `allowlist_test_${process.pid}_${Math.floor(
    Math.random() * 1e9,
  )}`;
  const admin = knexFactory({ client: 'pg', connection: TEST_PG_URL });
  await admin.raw('CREATE DATABASE ??', [name]);
  const url = new URL(TEST_PG_URL!);
  url.pathname = `/${name}`;
  const knex = knexFactory({ client: 'pg', connection: url.toString() });
  return {
    knex,
    drop: async () => {
      await knex.destroy();
      await admin.raw('DROP DATABASE IF EXISTS ?? WITH (FORCE)', [name]);
      await admin.destroy();
    },
  };
}
