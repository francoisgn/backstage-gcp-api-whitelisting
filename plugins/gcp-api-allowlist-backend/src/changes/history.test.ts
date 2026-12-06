import { mockServices } from '@backstage/backend-test-utils';
import { createSimulatedGitOpsProvider } from '@belayline/backstage-plugin-gcp-core-node';
import type { GcpGitOpsProvider } from '@belayline/backstage-plugin-gcp-core-node';
import { createMemoryChangeStore } from './memoryChanges';
import { createHistoryTracker } from './history';

const PROJECT_A = 'proj-a';
const REPO = 'infra/gcp-projects';
const NOW = new Date('2026-12-06T10:00:00Z');

async function seed(
  changes: ReturnType<typeof createMemoryChangeStore>,
  status: 'MR_OPEN' | 'APPLIED' | 'REJECTED',
  extra: { mrId?: string; shadow?: boolean } = {},
) {
  const row = await changes.create({
    projectId: PROJECT_A,
    actorEmail: 'dev@example.com',
    kind: 'SELF_SERVICE',
    apisToEnable: ['allowed.googleapis.com'],
    apisToDisable: [],
    status,
    shadow: extra.shadow,
    now: NOW,
  });
  await changes.update(row.id, {
    branch: 'backstage/api-allowlist/proj-a/abc',
    ...(extra.mrId
      ? {
          mrId: extra.mrId,
          mrUrl: `https://git.example.com/${REPO}/-/merge_requests/${extra.mrId}`,
        }
      : {}),
    now: NOW,
  });
  return row.id;
}

function provider(
  answers: Partial<
    Pick<GcpGitOpsProvider, 'getChangeRequestState' | 'getPipelineStatus'>
  >,
): GcpGitOpsProvider {
  return { ...createSimulatedGitOpsProvider(), ...answers };
}

describe('createHistoryTracker', () => {
  it('asks the provider about open merge requests only, and stores a final state', async () => {
    const changes = createMemoryChangeStore();
    const open = await seed(changes, 'MR_OPEN', { mrId: '7' });
    await seed(changes, 'APPLIED', { mrId: '6' });
    await seed(changes, 'REJECTED', { shadow: true });
    const getChangeRequestState = jest.fn(async () => 'merged' as const);
    const getPipelineStatus = jest.fn(async () => ({
      state: 'success' as const,
      url: 'https://git.example.com/pipelines/1',
    }));
    const tracker = createHistoryTracker({
      changes,
      gitops: provider({ getChangeRequestState, getPipelineStatus }),
      repository: REPO,
      logger: mockServices.logger.mock(),
      now: () => NOW,
    });

    const items = await tracker.list(PROJECT_A, 50);

    expect(items.map(i => [i.status, i.gitopsStatus])).toEqual([
      ['REJECTED', 'DRY_RUN'],
      ['APPLIED', 'APPLIED'],
      ['APPLIED', 'APPLIED'],
    ]);
    expect(getChangeRequestState).toHaveBeenCalledTimes(1);
    expect(getChangeRequestState).toHaveBeenCalledWith(
      expect.objectContaining({ repository: REPO, id: '7' }),
    );
    const stored = changes.rows.find(r => r.id === open)!;
    expect(stored.status).toBe('APPLIED');
    expect(stored.pipelineUrl).toBe('https://git.example.com/pipelines/1');
  });

  it('shows PIPELINE_RUNNING without storing it', async () => {
    const changes = createMemoryChangeStore();
    await seed(changes, 'MR_OPEN', { mrId: '7' });
    const tracker = createHistoryTracker({
      changes,
      gitops: provider({
        getChangeRequestState: async () => 'open',
        getPipelineStatus: async () => ({ state: 'running' }),
      }),
      repository: REPO,
      logger: mockServices.logger.mock(),
    });
    const [item] = await tracker.list(PROJECT_A, 50);
    expect(item.gitopsStatus).toBe('PIPELINE_RUNNING');
    expect(changes.rows[0].status).toBe('MR_OPEN');
  });

  it('shows UNKNOWN, never FAILED, when the provider fails, and keeps the request open', async () => {
    const changes = createMemoryChangeStore();
    await seed(changes, 'MR_OPEN', { mrId: '7' });
    const tracker = createHistoryTracker({
      changes,
      gitops: provider({
        getChangeRequestState: async () => {
          throw new Error('provider down');
        },
      }),
      repository: REPO,
      logger: mockServices.logger.mock(),
    });
    const [item] = await tracker.list(PROJECT_A, 50);
    expect(item.gitopsStatus).toBe('UNKNOWN');
    expect(changes.rows[0].status).toBe('MR_OPEN');
  });

  it('keeps MR_OPEN for a request without a merge request id (recorded before it was stored)', async () => {
    const changes = createMemoryChangeStore();
    await seed(changes, 'MR_OPEN');
    const getChangeRequestState = jest.fn();
    const tracker = createHistoryTracker({
      changes,
      gitops: provider({ getChangeRequestState }),
      repository: REPO,
      logger: mockServices.logger.mock(),
    });
    const [item] = await tracker.list(PROJECT_A, 50);
    expect(item.gitopsStatus).toBe('MR_OPEN');
    expect(getChangeRequestState).not.toHaveBeenCalled();
  });

  it('stores REJECTED with a reason when the merge request was closed without merge', async () => {
    const changes = createMemoryChangeStore();
    await seed(changes, 'MR_OPEN', { mrId: '7' });
    const tracker = createHistoryTracker({
      changes,
      gitops: provider({
        getChangeRequestState: async () => 'closed',
        getPipelineStatus: async () => ({ state: 'unknown' }),
      }),
      repository: REPO,
      logger: mockServices.logger.mock(),
    });
    const [item] = await tracker.list(PROJECT_A, 50);
    expect(item).toMatchObject({
      gitopsStatus: 'REJECTED',
      status: 'REJECTED',
      decisionReason: 'closed-without-merge',
    });
  });
});
