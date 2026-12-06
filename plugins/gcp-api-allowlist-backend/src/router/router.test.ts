import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import {
  gcpApiAllowlistAdminManagePermission,
  gcpApiAllowlistProjectReadPermission,
  gcpApiAllowlistProjectTogglePermission,
} from '@belayline/backstage-plugin-gcp-api-allowlist-common';
import {
  createInMemoryAuditLog,
  createSimulatedGitOpsProvider,
  createSimulatedItsmHook,
  createSimulatedProjectAccessResolver,
  createSimulatedServiceUsageClient,
  UserIdentityResolver,
} from '@belayline/backstage-plugin-gcp-core-node';
import { createBuiltInPatcher } from '@belayline/backstage-plugin-gcp-api-allowlist-node';
import express from 'express';
import request from 'supertest';
import { createChangeSubmitter } from '../changes/submitChanges';
import { createMemoryChangeStore } from '../changes/memoryChanges';
import { testCatalog } from '../database/testFixtures';
import { createProjectApiReader } from '../projects/projectApis';
import { createApiRouter } from './router';

const PROJECT_A = 'proj-a';
const PROJECT_HIDDEN = 'proj-hidden';

const REPO = 'infra/gcp-projects';
const FILE = `projects/dev/${PROJECT_A}/apis.auto.tfvars`;

function app(options: {
  allow: string[];
  syncResult?: 'ran' | 'already-running';
}) {
  const permissions = mockServices.permissions.mock({
    authorize: async requests =>
      requests.map(r => ({
        result: options.allow.includes(r.permission.name)
          ? AuthorizeResult.ALLOW
          : AuthorizeResult.DENY,
      })),
  });
  const identity: UserIdentityResolver = {
    resolve: async () => ({
      email: 'dev@example.com',
      userEntityRef: 'user:default/dev',
      ownershipEntityRefs: ['user:default/dev'],
      groupEmails: ['team-a@example.com'],
      userGroups: ['team-a@example.com'],
    }),
  };
  const changes = createMemoryChangeStore();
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
        {
          projectId: PROJECT_HIDDEN,
          displayName: 'H',
          labels: {},
          grants: [{ principal: 'x@example.com', level: 'admin' }],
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
  });
  const submitter = createChangeSubmitter({
    reader,
    changes,
    gitops: createSimulatedGitOpsProvider({
      files: { [REPO]: { [FILE]: 'activate_apis = []\n' } },
    }),
    itsm: createSimulatedItsmHook(),
    audit: createInMemoryAuditLog(),
    logger: mockServices.logger.mock(),
    patcher: createBuiltInPatcher('tfvars-list', {
      filePathTemplate: 'projects/{environment}/{projectId}/apis.auto.tfvars',
      variableName: 'activate_apis',
    }),
    settings: {
      repository: REPO,
      targetBranch: 'main',
      branchPrefix: 'backstage/api-allowlist',
      shadowMode: false,
      recordInItsm: true,
    },
  });
  const syncCatalog = jest.fn(async () =>
    options.syncResult === 'already-running'
      ? ({ status: 'already-running' } as const)
      : ({
          status: 'ran',
          outcome: 'ok',
          details: {},
        } as const),
  );
  const router = createApiRouter({
    httpAuth: mockServices.httpAuth({
      defaultCredentials: mockCredentials.user('user:default/dev'),
    }),
    permissions,
    identity,
    reader,
    submitter,
    history: (projectId, limit) =>
      changes.listOpen(projectId).then(rows => rows.slice(0, limit)),
    catalog: () => ({ catalog: testCatalog() }),
    syncCatalog,
    logger: mockServices.logger.mock(),
  });
  const server = express().use(router);
  return { server, syncCatalog };
}

const ALL = [
  gcpApiAllowlistProjectReadPermission.name,
  gcpApiAllowlistProjectTogglePermission.name,
  gcpApiAllowlistAdminManagePermission.name,
];
const READ_ONLY = [gcpApiAllowlistProjectReadPermission.name];

describe('createApiRouter', () => {
  it('lists the user projects and the catalog with the read permission', async () => {
    const { server } = app({ allow: READ_ONLY });
    const projects = await request(server).get('/v1/projects');
    expect(projects.status).toBe(200);
    expect(projects.body.items.map((p: any) => p.projectId)).toEqual([
      PROJECT_A,
    ]);
    const catalog = await request(server).get('/v1/catalog');
    expect(catalog.status).toBe(200);
    expect(catalog.body.catalog.entries).toHaveLength(4);
  });

  it('answers 403 FORBIDDEN without the read permission', async () => {
    const { server } = app({ allow: [] });
    const res = await request(server).get('/v1/projects');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('answers 404 for a project outside the user scope', async () => {
    const { server } = app({ allow: ALL });
    const res = await request(server).get(
      `/v1/projects/${PROJECT_HIDDEN}/apis`,
    );
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    const history = await request(server).get(
      `/v1/projects/${PROJECT_HIDDEN}/history`,
    );
    expect(history.status).toBe(404);
  });

  it('returns the switchboard rows, without toggles when the toggle permission is denied', async () => {
    const full = await request(app({ allow: ALL }).server).get(
      `/v1/projects/${PROJECT_A}/apis`,
    );
    expect(full.status).toBe(200);
    expect(full.body.canToggle).toBe(true);
    const readOnly = await request(app({ allow: READ_ONLY }).server).get(
      `/v1/projects/${PROJECT_A}/apis`,
    );
    expect(readOnly.body.canToggle).toBe(false);
    expect(readOnly.body.rows.some((r: any) => r.action === 'toggle')).toBe(
      false,
    );
  });

  it('answers 400 with issue paths only (no values) for an invalid payload', async () => {
    const { server } = app({ allow: ALL });
    const res = await request(server)
      .post(`/v1/projects/${PROJECT_A}/changes`)
      .send({ toggles: [{ service: 'secret-value-xyz', enable: 'yes' }] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_REQUEST');
    expect(res.body.error.details.issues).toEqual([
      { path: '/toggles/0/enable', code: 'invalid_type' },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('secret-value-xyz');
  });

  it('answers 403 on a change without the toggle permission', async () => {
    const { server } = app({ allow: READ_ONLY });
    const res = await request(server)
      .post(`/v1/projects/${PROJECT_A}/changes`)
      .send({ toggles: [{ service: 'allowed.googleapis.com', enable: true }] });
    expect(res.status).toBe(403);
  });

  it('opens a change request (201) and shows it in the history', async () => {
    const { server } = app({ allow: ALL });
    const res = await request(server)
      .post(`/v1/projects/${PROJECT_A}/changes`)
      .send({
        toggles: [{ service: 'allowed.googleapis.com', enable: true }],
        reason: 'feature',
      });
    expect(res.status).toBe(201);
    expect(res.body.request.status).toBe('MR_OPEN');
    const history = await request(server).get(
      `/v1/projects/${PROJECT_A}/history`,
    );
    expect(history.body.items).toHaveLength(1);
  });

  it('runs a manual catalog sync for an admin, 409 when one is already running, 403 otherwise', async () => {
    const ok = app({ allow: ALL });
    expect(
      (await request(ok.server).post('/v1/super/catalog/sync')).status,
    ).toBe(200);
    const busy = app({ allow: ALL, syncResult: 'already-running' });
    const res = await request(busy.server).post('/v1/super/catalog/sync');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    const denied = app({ allow: READ_ONLY });
    expect(
      (await request(denied.server).post('/v1/super/catalog/sync')).status,
    ).toBe(403);
    expect(denied.syncCatalog).not.toHaveBeenCalled();
  });
});
