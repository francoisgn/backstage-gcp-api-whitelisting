import { withAdvisoryLock } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import type { Knex } from 'knex';
import type { Stores } from './stores';

export type JobResult =
  | { status: 'ran'; outcome: string; details: Record<string, unknown> }
  | { status: 'already-running' };

/**
 * Runs a job once across replicas (SUITE.md §5 "Jobs"): a PostgreSQL advisory lock named after the job (gcp-core
 * `withAdvisoryLock`, non-blocking), one `api_job_runs` row per run. A thrown error is recorded as `failed`, without
 * its message (it may hold a URL or a token).
 */
export async function runLockedJob(options: {
  knex: Knex;
  jobs: Stores['jobs'];
  job: string;
  run: () => Promise<{ outcome: string; details: Record<string, unknown> }>;
  now?: () => Date;
}): Promise<JobResult> {
  const now = options.now ?? (() => new Date());
  const locked = await withAdvisoryLock(
    options.knex,
    `gcp-api-allowlist:${options.job}`,
    async () => {
      const id = await options.jobs.start(options.job, now());
      let result: { outcome: string; details: Record<string, unknown> };
      try {
        result = await options.run();
      } catch {
        result = { outcome: 'failed', details: {} };
      }
      await options.jobs.finish(id, result.outcome, result.details, now());
      return result;
    },
  );
  return locked.acquired
    ? { status: 'ran', ...locked.result }
    : { status: 'already-running' };
}
