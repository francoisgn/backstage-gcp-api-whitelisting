import type {
  ChangeRequestStatus,
  GitOpsTrackingStatus,
} from '../contracts/rest';

/**
 * CI pipeline state of a merge or pull request, as gcp-core's GitOps provider normalises it (`PipelineState` of
 * `@gcp-backstage/backstage-plugin-gcp-core-common`).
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
 * The GitOps status of a change request for the history and pipeline tracker (spec §4.2 item 4), named for what was
 * observed. A provider that cannot answer is `UNKNOWN`, never `FAILED`. A merged request is `MERGED` whatever its
 * pipeline said: the pipeline read is the one of the request before the merge, not the apply on the target branch,
 * so it proves nothing about the apply; {@link isBatchApplied} turns `MERGED` into `APPLIED` once the live state
 * shows the batch. A closed request is `REJECTED`. Final states are returned in `persist`, so that the request stops
 * blocking its APIs. Pure.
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
  return { display: 'MERGED', persist: 'MERGED' };
}

/**
 * Whether the live state of the project shows a batch: every API it enables is enabled and every API it disables is
 * not (service names compared without case). `APPLIED` means this was observed, not that a pipeline passed. Pure.
 *
 * @public
 */
export function isBatchApplied(
  batch: {
    apisToEnable: readonly string[];
    apisToDisable: readonly string[];
  },
  enabledServices: readonly string[],
): boolean {
  const enabled = new Set(enabledServices.map(s => s.toLowerCase()));
  return (
    batch.apisToEnable.every(s => enabled.has(s.toLowerCase())) &&
    batch.apisToDisable.every(s => !enabled.has(s.toLowerCase()))
  );
}
