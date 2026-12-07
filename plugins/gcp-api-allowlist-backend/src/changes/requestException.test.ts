import {
  createInMemoryAuditLog,
  createSimulatedProjectAccessResolver,
  createSimulatedServiceUsageClient,
} from '@gcp-backstage/backstage-plugin-gcp-core-node';
import type { AuditEntry } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { testCatalog } from '../database/testFixtures';
import { createProjectApiReader } from '../projects/projectApis';
import { createMemoryLedger } from './ledger';
import { createMemoryChangeStore } from './memoryChanges';
import { createExceptionRequester } from './requestException';

const PROJECT_A = 'proj-a';
const USER = { email: 'dev@example.com', userGroups: ['team-a@example.com'] };
const NOW = new Date('2026-12-06T10:00:00Z');

function setup(level: 'configure' | 'read' = 'configure', failAudit = false) {
  const changes = createMemoryChangeStore();
  const memoryAudit = createInMemoryAuditLog({ now: () => NOW });
  const audit = Object.assign(Object.create(memoryAudit), {
    entries: memoryAudit.entries,
    append: async (entry: AuditEntry) => {
      if (failAudit) throw new Error('audit table unavailable');
      return memoryAudit.append(entry);
    },
  }) as typeof memoryAudit;
  const projects = createSimulatedProjectAccessResolver({
    everyoneReads: false,
    projects: [
      {
        projectId: PROJECT_A,
        displayName: 'A',
        environment: 'dev',
        labels: {},
        grants: [{ principal: 'team-a@example.com', level }],
      },
    ],
  });
  const reader = createProjectApiReader({
    projects,
    serviceUsage: createSimulatedServiceUsageClient({
      [PROJECT_A]: ['locked.googleapis.com'],
    }),
    catalog: () => testCatalog(),
    openChanges: id => changes.listOpen(id),
    activeExceptions: async () => [],
    ignoreServices: [],
    now: () => NOW,
  });
  const requester = createExceptionRequester({
    reader,
    changes,
    audit,
    now: () => NOW,
    ledger: createMemoryLedger(changes, audit),
  });
  return { changes, audit, requester, reader, projects };
}

describe('createExceptionRequester', () => {
  it('records a PENDING_APPROVAL exception request with its justification and audits it', async () => {
    const { requester, changes, audit } = setup();
    const { request } = await requester.request(
      USER,
      PROJECT_A,
      {
        service: 'restricted.googleapis.com',
        justification: 'Models X, 100/month, internal data',
      },
      { mayToggle: true },
    );

    expect(request).toMatchObject({
      projectId: PROJECT_A,
      environment: 'dev',
      kind: 'EXCEPTION',
      status: 'PENDING_APPROVAL',
      apisToEnable: ['restricted.googleapis.com'],
      apisToDisable: [],
      justification: 'Models X, 100/month, internal data',
      actorEmail: 'dev@example.com',
    });
    expect(changes.rows).toHaveLength(1);
    const { items } = await audit.list({});
    expect(items[0]).toMatchObject({
      actor: 'dev@example.com',
      action: 'gcp-api-allowlist.exception.request',
      target: PROJECT_A,
      dryRun: false,
    });
  });

  it('refuses a second request for the same API while one is pending (CONFLICT)', async () => {
    const { requester } = setup();
    const body = {
      service: 'restricted.googleapis.com',
      justification: 'why',
    };
    await requester.request(USER, PROJECT_A, body, { mayToggle: true });
    await expect(
      requester.request(USER, PROJECT_A, body, { mayToggle: true }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'duplicate-pending' },
    });
  });

  it.each([
    ['allowed.googleapis.com', 'not-restricted'],
    ['forbidden.googleapis.com', 'not-restricted'],
    ['unknown.googleapis.com', 'unknown-service'],
  ])('refuses %s with INVALID_REQUEST (%s)', async (service, reason) => {
    const { requester, changes } = setup();
    await expect(
      requester.request(
        USER,
        PROJECT_A,
        { service, justification: 'why' },
        { mayToggle: true },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST', details: { reason } });
    expect(changes.rows).toHaveLength(0);
  });

  it('refuses a user without configure access or without the toggle permission (FORBIDDEN)', async () => {
    const readOnly = setup('read');
    await expect(
      readOnly.requester.request(
        USER,
        PROJECT_A,
        { service: 'restricted.googleapis.com', justification: 'why' },
        { mayToggle: true },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const noPermission = setup();
    await expect(
      noPermission.requester.request(
        USER,
        PROJECT_A,
        { service: 'restricted.googleapis.com', justification: 'why' },
        { mayToggle: false },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('answers 409 busy when another submission holds the project lock', async () => {
    const { changes, audit } = setup();
    const busy = createExceptionRequester({
      reader: setup().reader,
      changes,
      audit,
      lock: async () => ({ acquired: false }),
    });
    await expect(
      busy.request(
        USER,
        PROJECT_A,
        { service: 'restricted.googleapis.com', justification: 'why' },
        { mayToggle: true },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'busy' } });
    expect(changes.rows).toHaveLength(0);
  });

  it('leaves no PENDING_APPROVAL row when its audit entry cannot be written', async () => {
    const { requester, changes } = setup('configure', true);
    await expect(
      requester.request(
        USER,
        PROJECT_A,
        { service: 'restricted.googleapis.com', justification: 'why' },
        { mayToggle: true },
      ),
    ).rejects.toThrow('audit table unavailable');
    expect(changes.rows).toEqual([]);
  });

  it('checks configure access with gcp-core checkProjectAccess on every write, whatever the project list says', async () => {
    const ctx = setup();
    const checkProjectAccess = jest.fn(async () => false);
    ctx.projects.checkProjectAccess = checkProjectAccess;
    const { requester } = ctx;
    await expect(
      requester.request(
        USER,
        PROJECT_A,
        { service: 'restricted.googleapis.com', justification: 'why' },
        { mayToggle: true },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(checkProjectAccess).toHaveBeenCalledWith(
      USER.email,
      USER.userGroups,
      PROJECT_A,
      'configure',
    );
  });
});
