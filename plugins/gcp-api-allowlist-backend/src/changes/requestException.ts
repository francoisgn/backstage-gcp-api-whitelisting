import {
  ExceptionRequest,
  GCP_API_ALLOWLIST_PLUGIN_ID,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { AuditLog } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import type { ChangeRequest } from '../database/stores';
import type { ProjectApiReader, UserScope } from '../projects/projectApis';
import type { ChangeLedger } from './ledger';
import { ChangeLock, ChangeStore, directLedger } from './submitChanges';

/**
 * "Request exception" for a `restricted` API (spec §4.2 item 2, §6.2 `POST /projects/:projectId/exceptions`): records
 * a `PENDING_APPROVAL` request with the justification, for the admin queue of LOT-003, and audits it. Nothing is sent
 * outside the plugin: the merge request is opened only once an admin approves (spec §4.3), so there is no external
 * write and no shadow mode here.
 */
export function createExceptionRequester(options: {
  reader: ProjectApiReader;
  changes: ChangeStore;
  audit: AuditLog;
  now?: () => Date;
  /** The per-project lock of the change submitter: the duplicate check and the insert are atomic. */
  lock?: ChangeLock;
  /** The row and its audit entry in one transaction (the plugin passes the database ledger). */
  ledger?: ChangeLedger;
}) {
  const now = options.now ?? (() => new Date());
  const ledger = options.ledger ?? directLedger(options.changes, options.audit);

  async function request(
    user: UserScope,
    projectId: string,
    body: ExceptionRequest,
    permissions: { mayToggle: boolean },
  ): Promise<{ request: ChangeRequest }> {
    if (!options.lock) return requestLocked(user, projectId, body, permissions);
    const locked = await options.lock(projectId, () =>
      requestLocked(user, projectId, body, permissions),
    );
    if (!locked.acquired) {
      throw new GcpCoreError(
        'CONFLICT',
        'another change is being submitted on this project',
        { reason: 'busy' },
      );
    }
    return locked.result;
  }

  async function requestLocked(
    user: UserScope,
    projectId: string,
    body: ExceptionRequest,
    permissions: { mayToggle: boolean },
  ): Promise<{ request: ChangeRequest }> {
    const live = await options.reader.getProjectApis(
      user,
      projectId,
      permissions,
    );
    if (live.status !== 'ok') {
      throw new GcpCoreError('CONFLICT', 'the project state cannot be read', {
        reason: 'project-unreadable',
      });
    }
    if (!live.canToggle) {
      throw new GcpCoreError('FORBIDDEN', 'not allowed to change this project');
    }
    await options.reader.requireAccess(user, projectId, 'configure');
    const key = body.service.toLowerCase();
    const row = live.rows.find(r => r.service.toLowerCase() === key);
    if (!row) {
      throw new GcpCoreError('INVALID_REQUEST', 'the request is refused', {
        reason: 'unknown-service',
      });
    }
    if (row.reason === 'pending') {
      throw new GcpCoreError(
        'CONFLICT',
        'a request for this API is already open',
        { reason: 'duplicate-pending', status: row.pendingStatus },
      );
    }
    if (row.tier !== 'restricted') {
      throw new GcpCoreError('INVALID_REQUEST', 'the request is refused', {
        reason: 'not-restricted',
      });
    }
    if (row.action !== 'request-exception') {
      throw new GcpCoreError('INVALID_REQUEST', 'the request is refused', {
        reason: row.reason ?? 'not-requestable',
      });
    }

    const created = await ledger.transaction(async tx => {
      const inserted = await tx.changes.create({
        projectId,
        environment: live.project.environment,
        actorEmail: user.email,
        kind: 'EXCEPTION',
        apisToEnable: [row.service],
        apisToDisable: [],
        justification: body.justification,
        status: 'PENDING_APPROVAL',
        now: now(),
      });
      // The justification goes to the request row only; the audit keeps its id, not the text.
      await tx.audit.append({
        actor: user.email,
        action: `${GCP_API_ALLOWLIST_PLUGIN_ID}.exception.request`,
        target: projectId,
        dryRun: false,
        details: { requestId: inserted.id, service: row.service },
      });
      return inserted;
    });
    return { request: created };
  }

  return { request };
}

export type ExceptionRequester = ReturnType<typeof createExceptionRequester>;
