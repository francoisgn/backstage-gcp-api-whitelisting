import type { LoggerService } from '@backstage/backend-plugin-api';
import {
  diffToggleBatch,
  GCP_API_ALLOWLIST_PLUGIN_ID,
  StagedToggle,
  ToggleBatchDiff,
} from '@belayline/backstage-plugin-gcp-api-allowlist-common';
import {
  GcpApiGitOpsPatcher,
  PatchError,
} from '@belayline/backstage-plugin-gcp-api-allowlist-node';
import { GcpCoreError } from '@belayline/backstage-plugin-gcp-core-common';
import {
  AuditLog,
  GcpGitOpsProvider,
  GcpItsmHook,
  replaceFileMutation,
  shadowWrite,
} from '@belayline/backstage-plugin-gcp-core-node';
import { createHash } from 'node:crypto';
import type { ChangeRequest, Stores } from '../database/stores';
import type { ProjectApiReader, UserScope } from '../projects/projectApis';

export type ChangeStore = Pick<
  Stores['changes'],
  'create' | 'update' | 'listOpen'
>;

export interface ChangeBatch {
  toggles: StagedToggle[];
  reason?: string;
}

export interface ChangeSubmitterSettings {
  /** `owner/repo` or `group/project` of `gitops.targetRepoUrl`. */
  repository: string;
  targetBranch: string;
  branchPrefix: string;
  /** `gcpApiAllowlist.shadowMode` OR `gcpCore.shadowMode`. */
  shadowMode: boolean;
  /** `itsm.recordSelfServiceChanges`. */
  recordInItsm: boolean;
}

const ACTION = `${GCP_API_ALLOWLIST_PLUGIN_ID}.change`;

/**
 * `<branchPrefix>/<projectId>/<12 hex>`: the same batch on the same project and the same base file always gives the
 * same branch. The base file is part of the key so that the same batch can be submitted again once the file changed.
 */
export function changeBranchName(
  prefix: string,
  projectId: string,
  apisToEnable: readonly string[],
  apisToDisable: readonly string[],
  baseContent: string,
): string {
  const key = JSON.stringify([
    projectId,
    [...apisToEnable].sort(),
    [...apisToDisable].sort(),
    createHash('sha256').update(baseContent).digest('hex'),
  ]);
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 12);
  return `${prefix}/${projectId}/${hash}`;
}

const lower = (s: string) => s.toLowerCase();
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length &&
  [...a].map(lower).sort().join() === [...b].map(lower).sort().join();

/**
 * "Apply via GitOps" (spec §4.2 item 3): runs the batch diff again on the server, patches the project's IaC file,
 * opens one merge or pull request through gcp-core's GitOps provider inside `shadowWrite()`, records the change in the
 * ITSM tool, and keeps the request row and the audit log in step. The MR is the source of truth: an ITSM failure
 * after it leaves the request `MR_OPEN` with a warning.
 */
export function createChangeSubmitter(options: {
  reader: ProjectApiReader;
  changes: ChangeStore;
  gitops: GcpGitOpsProvider;
  itsm: GcpItsmHook;
  audit: AuditLog;
  logger: LoggerService;
  patcher: GcpApiGitOpsPatcher;
  settings: ChangeSubmitterSettings;
  now?: () => Date;
}) {
  const now = options.now ?? (() => new Date());
  const { settings } = options;

  async function submit(
    user: UserScope,
    projectId: string,
    batch: ChangeBatch,
    permissions: { mayToggle: boolean },
  ): Promise<{ request: ChangeRequest; diff: ToggleBatchDiff }> {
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

    // Compared with the toggles as sent: once pending, the switchboard rows no longer offer them.
    const wantEnable = batch.toggles.filter(t => t.enable).map(t => t.service);
    const wantDisable = batch.toggles
      .filter(t => !t.enable)
      .map(t => t.service);
    const open = await options.changes.listOpen(projectId);
    if (
      open.some(
        change =>
          sameSet(change.apisToEnable, wantEnable) &&
          sameSet(change.apisToDisable, wantDisable),
      )
    ) {
      throw new GcpCoreError('CONFLICT', 'the same batch is already pending', {
        reason: 'duplicate-pending',
      });
    }
    const diff = diffToggleBatch(live.rows, batch.toggles);
    if (!diff.ok) {
      throw new GcpCoreError('INVALID_REQUEST', 'the batch is refused', {
        ...(diff.error ? { error: diff.error } : {}),
        refusals: diff.refusals,
      });
    }

    const { project } = live;
    const path = options.patcher.resolveTargetFilePath(
      projectId,
      project.environment,
    );
    const before =
      (await options.gitops.readFile(
        settings.repository,
        path,
        settings.targetBranch,
      )) ?? '';
    let after: string;
    try {
      after = options.patcher.applyPatch({
        projectId,
        environment: project.environment,
        currentFileContent: before,
        apisToEnable: diff.apisToEnable,
        apisToDisable: diff.apisToDisable,
        actorEmail: user.email,
      });
    } catch (error) {
      if (error instanceof PatchError) {
        throw new GcpCoreError('CONFLICT', 'the IaC file cannot be patched', {
          reason: error.code,
          file: path,
        });
      }
      throw error;
    }

    const branch = changeBranchName(
      settings.branchPrefix,
      projectId,
      diff.apisToEnable,
      diff.apisToDisable,
      before,
    );
    const summary = `${projectId}: ${diff.summary} (${[
      ...diff.apisToEnable.map(s => `+${s}`),
      ...diff.apisToDisable.map(s => `-${s}`),
    ].join(', ')})`;
    const base = {
      projectId,
      environment: project.environment,
      actorEmail: user.email,
      kind: 'SELF_SERVICE' as const,
      apisToEnable: diff.apisToEnable,
      apisToDisable: diff.apisToDisable,
      justification: batch.reason,
    };

    let written;
    try {
      written = await shadowWrite({
        shadowMode: settings.shadowMode,
        logger: options.logger,
        action: `${ACTION}.open`,
        target: projectId,
        actor: user.email,
        audit: options.audit,
        reason: batch.reason,
        details: {
          branch,
          file: path,
          apisToEnable: diff.apisToEnable,
          apisToDisable: diff.apisToDisable,
          ...(settings.shadowMode ? { before, after } : {}),
        },
        write: () =>
          options.gitops.openChangeRequest({
            repository: settings.repository,
            baseBranch: settings.targetBranch,
            branch,
            title: `API allowlist: ${summary}`,
            description: [
              `Requested by ${user.email} from Backstage (${GCP_API_ALLOWLIST_PLUGIN_ID}).`,
              batch.reason ? `Reason: ${batch.reason}` : '',
            ]
              .filter(Boolean)
              .join('\n\n'),
            commitMessage: `API allowlist: ${summary}`,
            mutations: [replaceFileMutation(path, after)],
            actorEmail: user.email,
          }),
      });
    } catch (error) {
      const failed = await options.changes.create({
        ...base,
        status: 'FAILED',
        now: now(),
      });
      await options.changes.update(failed.id, { branch, now: now() });
      throw error;
    }

    if (!written.executed || written.result.status !== 'opened') {
      // Shadow mode (ours, gcp-core's or the provider's) or nothing to change: recorded, never pending.
      const shadow =
        !written.executed || written.result.status === 'shadow_skip';
      const row = await options.changes.create({
        ...base,
        status: 'REJECTED',
        shadow,
        now: now(),
      });
      const decisionReason = shadow ? 'shadow_skip' : 'no_change';
      await options.changes.update(row.id, {
        branch,
        decisionReason,
        now: now(),
      });
      return { request: { ...row, branch, decisionReason }, diff };
    }

    const mrUrl = written.result.changeRequest?.url;
    const mrId = written.result.changeRequest?.id;
    const row = await options.changes.create({
      ...base,
      status: 'MR_OPEN',
      now: now(),
    });
    let ticket: { itsmTicketKey?: string; itsmTicketUrl?: string } = {};
    if (settings.recordInItsm) {
      ticket = await recordInItsm(user, projectId, summary, diff, mrUrl);
    }
    await options.changes.update(row.id, {
      branch,
      mrId,
      mrUrl,
      ...ticket,
      now: now(),
    });
    return { request: { ...row, branch, mrId, mrUrl, ...ticket }, diff };
  }

  async function recordInItsm(
    user: UserScope,
    projectId: string,
    summary: string,
    diff: ToggleBatchDiff,
    mrUrl: string | undefined,
  ): Promise<{ itsmTicketKey?: string; itsmTicketUrl?: string }> {
    let result;
    try {
      result = await options.itsm.recordEvent({
        plugin: GCP_API_ALLOWLIST_PLUGIN_ID,
        action: 'api.toggle',
        actorEmail: user.email,
        projectId,
        summary,
        details: {
          apisToEnable: diff.apisToEnable,
          apisToDisable: diff.apisToDisable,
        },
        externalUrl: mrUrl,
      });
    } catch {
      result = { status: 'failed' as const };
    }
    if (result.status === 'failed') {
      // The error text of a tracker may hold a URL or a token: it is not copied.
      await options.audit.append({
        actor: user.email,
        action: `${ACTION}.itsm_failed`,
        target: projectId,
        dryRun: false,
        details: { itsm: options.itsm.id, mrUrl },
      });
      options.logger.warn(
        `ITSM record failed for a change on ${projectId}; the merge request stays open`,
      );
      return {};
    }
    return {
      ...(result.ticketKey ? { itsmTicketKey: result.ticketKey } : {}),
      ...(result.ticketUrl ? { itsmTicketUrl: result.ticketUrl } : {}),
    };
  }

  return { submit };
}

export type ChangeSubmitter = ReturnType<typeof createChangeSubmitter>;
