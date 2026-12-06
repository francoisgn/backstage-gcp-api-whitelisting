import { mockServices } from '@backstage/backend-test-utils';
import {
  createInMemoryAuditLog,
  createSimulatedGitOpsProvider,
  createSimulatedItsmHook,
  createSimulatedProjectAccessResolver,
  createSimulatedServiceUsageClient,
  GcpGitOpsProvider,
  GcpItsmHook,
} from '@belayline/backstage-plugin-gcp-core-node';
import { GcpCoreError } from '@belayline/backstage-plugin-gcp-core-common';
import { createBuiltInPatcher } from '@belayline/backstage-plugin-gcp-api-allowlist-node';
import { testCatalog } from '../database/testFixtures';
import { createProjectApiReader } from '../projects/projectApis';
import { createMemoryChangeStore } from './memoryChanges';
import { changeBranchName, createChangeSubmitter } from './submitChanges';

const PROJECT_A = 'proj-a';

const USER = { email: 'dev@example.com', userGroups: ['team-a@example.com'] };
const NOW = new Date('2026-12-06T10:00:00Z');
const REPO = 'infra/gcp-projects';
const FILE = `projects/dev/${PROJECT_A}/apis.auto.tfvars`;
const TFVARS = 'activate_apis = [\n  "locked.googleapis.com",\n]\n';

function setup(
  options: {
    shadowMode?: boolean;
    gitops?: GcpGitOpsProvider;
    itsm?: GcpItsmHook;
  } = {},
) {
  const changes = createMemoryChangeStore();
  const audit = createInMemoryAuditLog({ now: () => NOW });
  const gitops =
    options.gitops ??
    createSimulatedGitOpsProvider({ files: { [REPO]: { [FILE]: TFVARS } } });
  const itsm = options.itsm ?? createSimulatedItsmHook();
  const reader = createProjectApiReader({
    projects: createSimulatedProjectAccessResolver({
      everyoneReads: false,
      projects: [
        {
          projectId: PROJECT_A,
          displayName: 'A',
          environment: 'dev',
          labels: {},
          grants: [{ principal: 'team-a@example.com', level: 'configure' }],
        },
      ],
    }),
    serviceUsage: createSimulatedServiceUsageClient({
      [PROJECT_A]: ['locked.googleapis.com'],
    }),
    catalog: () => testCatalog(),
    openChanges: id => changes.listOpen(id),
    activeExceptions: async () => [],
    ignoreServices: [],
    now: () => NOW,
  });
  const submitter = createChangeSubmitter({
    reader,
    changes,
    gitops,
    itsm,
    audit,
    logger: mockServices.logger.mock(),
    patcher: createBuiltInPatcher('tfvars-list', {
      filePathTemplate: 'projects/{environment}/{projectId}/apis.auto.tfvars',
      variableName: 'activate_apis',
    }),
    settings: {
      repository: REPO,
      targetBranch: 'main',
      branchPrefix: 'backstage/api-allowlist',
      shadowMode: options.shadowMode ?? false,
      recordInItsm: true,
    },
    now: () => NOW,
  });
  return { submitter, changes, audit, gitops, itsm };
}

const ENABLE_ALLOWED = {
  toggles: [{ service: 'allowed.googleapis.com', enable: true }],
  reason: 'needed for a feature',
};

describe('createChangeSubmitter', () => {
  it('opens one change request with only the target file, a deterministic branch, and records it', async () => {
    const { submitter, changes, gitops, itsm } = setup();
    const result = await submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, {
      mayToggle: true,
    });

    const sim = gitops as ReturnType<typeof createSimulatedGitOpsProvider>;
    expect(sim.requests).toHaveLength(1);
    const request = sim.requests[0];
    expect(request.branch).toMatch(
      /^backstage\/api-allowlist\/proj-a\/[0-9a-f]{12}$/,
    );
    expect(request.mutations.map(m => m.path)).toEqual([FILE]);
    expect(request.mutations[0].apply(TFVARS)).toContain(
      '"allowed.googleapis.com"',
    );
    expect(request.actorEmail).toBe('dev@example.com');

    expect(result.request).toMatchObject({
      status: 'MR_OPEN',
      shadow: false,
      apisToEnable: ['allowed.googleapis.com'],
      apisToDisable: [],
      branch: request.branch,
      itsmTicketKey: 'SIM-1',
    });
    expect(result.request.mrUrl).toBeDefined();
    expect(changes.rows[0].mrUrl).toBe(result.request.mrUrl);
    expect(changes.rows[0].mrId).toBe('1');
    const events = (itsm as ReturnType<typeof createSimulatedItsmHook>).events;
    expect(events[0]).toMatchObject({
      plugin: 'gcp-api-allowlist',
      action: 'api.toggle',
      projectId: PROJECT_A,
      externalUrl: result.request.mrUrl,
    });
  });

  it('gives the same branch for the same batch (deterministic)', async () => {
    const a = setup();
    const b = setup();
    const ra = await a.submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, {
      mayToggle: true,
    });
    const rb = await b.submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, {
      mayToggle: true,
    });
    expect(ra.request.branch).toBe(rb.request.branch);
  });

  it('in shadow mode sends nothing, audits shadow_skip with the would-be file, and does not block a new batch', async () => {
    const { submitter, gitops, itsm, audit, changes } = setup({
      shadowMode: true,
    });
    const result = await submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, {
      mayToggle: true,
    });

    expect(
      (gitops as ReturnType<typeof createSimulatedGitOpsProvider>).requests,
    ).toHaveLength(0);
    expect(
      (itsm as ReturnType<typeof createSimulatedItsmHook>).events,
    ).toHaveLength(0);
    expect(result.request).toMatchObject({ shadow: true });
    expect(await changes.listOpen(PROJECT_A)).toEqual([]);
    const entry = audit.entries.find(e => e.dryRun);
    expect(entry?.details).toMatchObject({
      outcome: 'shadow_skip',
      file: FILE,
    });
    expect(String(entry?.details?.after)).toContain('"allowed.googleapis.com"');
  });

  it('marks the request FAILED and opens no ticket when the git provider fails', async () => {
    const failing: GcpGitOpsProvider = {
      ...createSimulatedGitOpsProvider({
        files: { [REPO]: { [FILE]: TFVARS } },
      }),
      openChangeRequest: async () => {
        throw new GcpCoreError('UPSTREAM_ERROR', 'gitops: HTTP 502');
      },
    };
    const itsm = createSimulatedItsmHook();
    const { submitter, changes } = setup({ gitops: failing, itsm });

    await expect(
      submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, { mayToggle: true }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
    expect(changes.rows.map(r => r.status)).toEqual(['FAILED']);
    expect(itsm.events).toHaveLength(0);
  });

  it('keeps MR_OPEN and audits a warning when the ITSM hook fails after the MR', async () => {
    const itsm: GcpItsmHook = {
      id: 'broken',
      recordEvent: async () => ({ status: 'failed', error: 'down' }),
    };
    const { submitter, audit } = setup({ itsm });
    const result = await submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, {
      mayToggle: true,
    });
    expect(result.request.status).toBe('MR_OPEN');
    expect(result.request.itsmTicketKey).toBeUndefined();
    expect(audit.entries.map(e => e.action)).toContain(
      'gcp-api-allowlist.change.itsm_failed',
    );
  });

  it('refuses the same batch while the first is pending (duplicate-pending)', async () => {
    const { submitter } = setup();
    await submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, {
      mayToggle: true,
    });
    await expect(
      submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, { mayToggle: true }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'duplicate-pending' },
    });
  });

  it('refuses a batch the switchboard would refuse, with the reasons', async () => {
    const { submitter } = setup();
    await expect(
      submitter.submit(
        USER,
        PROJECT_A,
        { toggles: [{ service: 'locked.googleapis.com', enable: false }] },
        { mayToggle: true },
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
      details: {
        refusals: [{ service: 'locked.googleapis.com', reason: 'locked' }],
      },
    });
  });

  it('refuses without the toggle right (FORBIDDEN)', async () => {
    const { submitter } = setup();
    await expect(
      submitter.submit(USER, PROJECT_A, ENABLE_ALLOWED, { mayToggle: false }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('changes the branch when the base file changed, so that a batch can be sent again', () => {
    const name = (base: string) =>
      changeBranchName('p', PROJECT_A, ['a.googleapis.com'], [], base);
    expect(name(TFVARS)).toBe(name(TFVARS));
    expect(name(TFVARS)).not.toBe(name(`${TFVARS}# edited\n`));
  });
});
