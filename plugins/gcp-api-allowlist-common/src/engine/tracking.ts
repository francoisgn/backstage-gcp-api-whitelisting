import type {
  ChangeRequestStatus,
  GitOpsTrackingStatus,
} from '../contracts/rest';

/**
 * CI pipeline state of a merge or pull request, as gcp-core's GitOps provider normalises it (`PipelineState` of
 * `@belayline/backstage-plugin-gcp-core-common`).
 *
 * @public
 */
export type TrackedPipelineState =
  | 'pending'
  | 'running'
  | 'success'
  | 'failed'
  | 'canceled'
  | 'unknown';

/** @public */
export interface TrackChangeRequestInput {
  status: ChangeRequestStatus;
  shadow: boolean;
  /**
   * The provider's view of an `MR_OPEN` request: the merge request state and its pipeline, or `unavailable` when the
   * provider could not answer. Omitted when the request has no merge request reference to ask about.
   */
  live?:
    | {
        changeState: 'open' | 'merged' | 'closed';
        pipeline: TrackedPipelineState;
      }
    | 'unavailable';
}

/** @public */
export interface TrackedChangeRequest {
  /** What the change history shows (spec §4.2 item 4). */
  display: GitOpsTrackingStatus;
  /** A final status to store, so that the request stops blocking its APIs. */
  persist?: ChangeRequestStatus;
}

/**
 * The GitOps status of a change request for the history and pipeline tracker (spec §4.2 item 4). A provider that
 * cannot answer, or a merged request whose pipeline is unknown, is `UNKNOWN`, never `FAILED`. Final states read
 * from the provider (applied, failed after merge, closed without merge) are returned in `persist`. Pure.
 *
 * @public
 */
export function trackChangeRequest(
  input: TrackChangeRequestInput,
): TrackedChangeRequest {
  if (input.status !== 'MR_OPEN') {
    if (input.status === 'REJECTED' && input.shadow) {
      return { display: 'DRY_RUN' };
    }
    return { display: input.status };
  }
  if (input.live === undefined) return { display: 'MR_OPEN' };
  if (input.live === 'unavailable') return { display: 'UNKNOWN' };

  const { changeState, pipeline } = input.live;
  const running = pipeline === 'pending' || pipeline === 'running';
  if (changeState === 'closed') {
    return { display: 'REJECTED', persist: 'REJECTED' };
  }
  if (changeState === 'open') {
    if (running) return { display: 'PIPELINE_RUNNING' };
    // A failed pipeline on an open request can still be fixed by a new commit: shown, not stored.
    return { display: pipeline === 'failed' ? 'FAILED' : 'MR_OPEN' };
  }
  if (running) return { display: 'PIPELINE_RUNNING' };
  if (pipeline === 'success') return { display: 'APPLIED', persist: 'APPLIED' };
  if (pipeline === 'failed' || pipeline === 'canceled') {
    return { display: 'FAILED', persist: 'FAILED' };
  }
  return { display: 'UNKNOWN' };
}
