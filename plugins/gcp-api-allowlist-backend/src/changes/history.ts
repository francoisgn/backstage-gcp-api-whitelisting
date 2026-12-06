import type { LoggerService } from '@backstage/backend-plugin-api';
import {
  HistoryItem,
  isBatchApplied,
  trackChangeRequest,
  TrackedPipelineState,
} from '@belayline/backstage-plugin-gcp-api-allowlist-common';
import type { GcpGitOpsProvider } from '@belayline/backstage-plugin-gcp-core-node';
import type { ChangeRequest, Stores } from '../database/stores';

const HTTPS = /^https:\/\/\S+$/;

type LiveState =
  | 'unavailable'
  | {
      changeState: 'open' | 'merged' | 'closed';
      pipeline: TrackedPipelineState;
      pipelineUrl?: string;
    };

/**
 * The change history and pipeline tracker (spec §4.2 item 4): the project's latest requests, each `MR_OPEN` one
 * refreshed from gcp-core's GitOps provider (merge request state, then pipeline status). A final state read from
 * the provider is stored, so that the request stops blocking its APIs; a provider failure shows `UNKNOWN` and
 * changes nothing. A `MERGED` request becomes `APPLIED` once the live state of the project shows its batch
 * (`enabledServices`, read at most once per list). Nothing runs in the background: requests are refreshed when
 * somebody reads the history.
 */
export function createHistoryTracker(options: {
  changes: Pick<Stores['changes'], 'listByProject' | 'update'>;
  gitops: Pick<
    GcpGitOpsProvider,
    'getChangeRequestState' | 'getPipelineStatus'
  >;
  /** The IaC repository of the merge requests; without one, open requests are not refreshed. */
  repository?: string;
  /** The services enabled on a project (Service Usage); without it, `MERGED` stays `MERGED`. */
  enabledServices?: (projectId: string) => Promise<readonly string[]>;
  logger: LoggerService;
  now?: () => Date;
}) {
  const now = options.now ?? (() => new Date());

  async function live(request: ChangeRequest): Promise<LiveState> {
    const ref = {
      repository: options.repository!,
      id: request.mrId!,
      url: request.mrUrl ?? '',
      branch: request.branch ?? '',
    };
    try {
      const changeState = await options.gitops.getChangeRequestState(ref);
      const pipeline = await options.gitops.getPipelineStatus(ref);
      return {
        changeState,
        pipeline: pipeline.state,
        ...(pipeline.url && HTTPS.test(pipeline.url)
          ? { pipelineUrl: pipeline.url }
          : {}),
      };
    } catch {
      // The provider's error text may hold a URL or a token: it is not logged.
      options.logger.warn(
        `GitOps status unavailable for change request ${request.id}`,
      );
      return 'unavailable';
    }
  }

  async function track(request: ChangeRequest): Promise<HistoryItem> {
    if (request.status !== 'MR_OPEN' || !request.mrId || !options.repository) {
      return {
        ...request,
        gitopsStatus: trackChangeRequest(request).display,
      };
    }
    const state = await live(request);
    const tracked = trackChangeRequest({ ...request, live: state });
    const pipelineUrl = state !== 'unavailable' ? state.pipelineUrl : undefined;
    const update = {
      ...(tracked.persist ? { status: tracked.persist } : {}),
      ...(tracked.persist === 'REJECTED'
        ? { decisionReason: 'closed-without-merge' }
        : {}),
      ...(pipelineUrl && pipelineUrl !== request.pipelineUrl
        ? { pipelineUrl }
        : {}),
    };
    if (Object.keys(update).length > 0) {
      await options.changes.update(request.id, { ...update, now: now() });
    }
    return { ...request, ...update, gitopsStatus: tracked.display };
  }

  /** `MERGED` rows whose batch the live state shows become `APPLIED`; the live state is read once. */
  async function reconcile(
    projectId: string,
    items: HistoryItem[],
  ): Promise<HistoryItem[]> {
    if (!options.enabledServices || !items.some(i => i.status === 'MERGED')) {
      return items;
    }
    let enabled: readonly string[];
    try {
      enabled = await options.enabledServices(projectId);
    } catch {
      // The error text may name a credential or a URL: it is not logged.
      options.logger.warn(
        `Live state of ${projectId} unavailable: merged requests stay MERGED`,
      );
      return items;
    }
    const out: HistoryItem[] = [];
    for (const item of items) {
      if (item.status !== 'MERGED' || !isBatchApplied(item, enabled)) {
        out.push(item);
        continue;
      }
      await options.changes.update(item.id, { status: 'APPLIED', now: now() });
      out.push({ ...item, status: 'APPLIED', gitopsStatus: 'APPLIED' });
    }
    return out;
  }

  async function list(
    projectId: string,
    limit: number,
  ): Promise<HistoryItem[]> {
    const requests = await options.changes.listByProject(projectId, limit);
    // Few open requests per project: refreshed one after the other to stay under the provider's rate limits.
    const items: HistoryItem[] = [];
    for (const request of requests) items.push(await track(request));
    return reconcile(projectId, items);
  }

  return { list };
}

export type HistoryTracker = ReturnType<typeof createHistoryTracker>;
