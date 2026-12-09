import { createInMemoryAuditLog } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import type { Knex } from 'knex';
import { AUDIT_LOG_TABLE, migrateDatabase } from '../database/migrations';
import {
  createTestDatabase,
  describeWithPostgres,
} from '../database/testDatabase';
import { createDatabaseLedger, createMemoryLedger } from './ledger';
import { createMemoryChangeStore } from './memoryChanges';

const NOW = new Date('2026-12-06T10:00:00Z');
const ROW = {
  projectId: ['proj', 'ledger'].join('-'),
  actorEmail: 'dev@example.com',
  kind: 'SELF_SERVICE' as const,
  apisToEnable: ['a.googleapis.com'],
  apisToDisable: [],
  status: 'FAILED' as const,
  now: NOW,
};
const ENTRY = {
  actor: 'dev@example.com',
  action: 'gcp-api-allowlist.change.failed',
  target: ROW.projectId,
  dryRun: false,
};

describe('createMemoryLedger', () => {
  it('commits the row and the audit entry together', async () => {
    const changes = createMemoryChangeStore();
    const audit = createInMemoryAuditLog();
    await createMemoryLedger(changes, audit).transaction(async tx => {
      await tx.changes.create(ROW);
      await tx.audit.append(ENTRY);
    });
    expect(changes.rows).toHaveLength(1);
    expect(audit.entries).toHaveLength(1);
  });

  it('rolls both back when the transaction fails', async () => {
    const changes = createMemoryChangeStore();
    const audit = createInMemoryAuditLog();
    await changes.create(ROW);
    await expect(
      createMemoryLedger(changes, audit).transaction(async tx => {
        const row = await tx.changes.create(ROW);
        await tx.changes.update('1', { status: 'APPLIED', now: NOW });
        await tx.audit.append(ENTRY);
        expect(row.id).toBe('2');
        throw new Error('audit failed');
      }),
    ).rejects.toThrow('audit failed');
    expect(changes.rows.map(r => r.status)).toEqual(['FAILED']);
    expect(audit.entries).toHaveLength(0);
  });
});

describeWithPostgres('createDatabaseLedger (PostgreSQL 16)', () => {
  let knex: Knex;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ knex, drop } = await createTestDatabase());
    await migrateDatabase(knex);
  });
  afterAll(async () => drop());

  it('writes the row and the audit entry in one transaction: a failure leaves neither', async () => {
    const ledger = createDatabaseLedger(knex, AUDIT_LOG_TABLE);
    await expect(
      ledger.transaction(async tx => {
        await tx.changes.create(ROW);
        await tx.audit.append(ENTRY);
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    expect(await knex('api_change_requests').count({ n: '*' })).toEqual([
      { n: '0' },
    ]);
    expect(await knex(AUDIT_LOG_TABLE).count({ n: '*' })).toEqual([{ n: '0' }]);

    await ledger.transaction(async tx => {
      await tx.changes.create(ROW);
      await tx.audit.append(ENTRY);
    });
    expect(await knex('api_change_requests').count({ n: '*' })).toEqual([
      { n: '1' },
    ]);
    expect(await knex(AUDIT_LOG_TABLE).count({ n: '*' })).toEqual([{ n: '1' }]);
  });
});
