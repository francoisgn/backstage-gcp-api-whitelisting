import type { ApiTier, CatalogEntry, CostImpact } from '../contracts/catalog';
import type { LoadedCatalog } from './catalog';
import {
  ApiException,
  classifyDrift,
  DriftKind,
  isExceptionActive,
} from './drift';

/**
 * A change already submitted (merge request open or pipeline running) and not yet seen in the live state.
 *
 * @public
 */
export interface PendingChange {
  service: string;
  action: 'enable' | 'disable';
  /**
   * `PENDING_APPROVAL`: an exception request waiting for an admin, nothing in Git yet, so the row keeps its live
   * state. `MR_OPEN` (default): a merge request is open.
   */
  status?: PendingStatus;
}

/** Status of the open request that blocks a row. @public */
export type PendingStatus = 'PENDING_APPROVAL' | 'MR_OPEN';

/** @public */
export type ApiState =
  | 'ENABLED'
  | 'DISABLED'
  | 'PENDING_ENABLE'
  | 'PENDING_DISABLE';

/**
 * What the switchboard may offer (spec §4.2): a switch, a "Request exception" button, or nothing.
 *
 * @public
 */
export type ApiAction = 'toggle' | 'request-exception' | 'none';

/**
 * Why no action is offered.
 *
 * @public
 */
export type ApiActionReason =
  | 'read-only'
  | 'pending'
  | 'environment-not-allowed'
  | 'restricted'
  | 'forbidden'
  | 'locked'
  | 'uncataloged'
  /** A tier this version does not know (a newer catalog, a corrupted cache): nothing is offered. */
  | 'unknown-tier';

/** One row of the switchboard. @public */
export interface MergedApiRow {
  service: string;
  displayName: string;
  category: string;
  tier: ApiTier | 'uncataloged';
  state: ApiState;
  action: ApiAction;
  reason?: ApiActionReason;
  drift?: DriftKind;
  /** Set while an open request covers this API: the switchboard shows it instead of a control. */
  pendingStatus?: PendingStatus;
  exception?: { expiresAt?: string };
  /** Set when the row has the `LOCKED_DISABLED` drift finding: a locked API disabled where it applies. */
  hint?: 'locked-disabled';
  description?: string;
  costImpact?: CostImpact;
  dependencies: string[];
  docsUrl?: string;
  approvalGuidance?: string;
}

/** @public */
export interface MergeProjectApisInput {
  enabledServices: readonly string[];
  catalog?: LoadedCatalog;
  /** The project environment from gcp-core, compared exactly to the catalog `environments`. */
  environment?: string;
  exceptions: readonly ApiException[];
  pending: readonly PendingChange[];
  now: Date;
  /** The user may submit changes on this project (gcp-core `configure` or higher, permission
   * `gcp.apiallowlist.project.toggle`). */
  canToggle: boolean;
  ignoreServices?: readonly string[];
}

// Locale-independent order (the same on every server), unlike localeCompare.
function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function decide(
  entry: CatalogEntry,
  enabled: boolean,
  input: MergeProjectApisInput,
): { action: ApiAction; reason?: ApiActionReason } {
  if (entry.tier === 'forbidden')
    return { action: 'none', reason: 'forbidden' };
  if (entry.tier === 'locked') return { action: 'none', reason: 'locked' };
  // No permissive default: only the two self-service tiers may offer an action.
  if (entry.tier !== 'allowed' && entry.tier !== 'restricted') {
    return { action: 'none', reason: 'unknown-tier' };
  }
  if (entry.tier === 'restricted' && enabled) {
    return { action: 'none', reason: 'restricted' };
  }
  if (!input.canToggle) return { action: 'none', reason: 'read-only' };
  const environmentAllowed =
    entry.environments === undefined ||
    (input.environment !== undefined &&
      entry.environments.includes(input.environment));
  if (!enabled && !environmentAllowed) {
    return { action: 'none', reason: 'environment-not-allowed' };
  }
  return {
    action: entry.tier === 'restricted' ? 'request-exception' : 'toggle',
  };
}

/**
 * Merges the live enabled APIs of one project with the catalog, the active exceptions and the pending changes
 * (spec §6.2, `GET /projects/:projectId/apis`): one row per catalog entry, then one per enabled API absent from the
 * catalog. Cataloged rows are sorted by category then service, uncataloged rows by service. Pure.
 *
 * @public
 */
export function mergeProjectApis(input: MergeProjectApisInput): MergedApiRow[] {
  const enabled = new Set(input.enabledServices.map(s => s.toLowerCase()));
  const pending = new Map(input.pending.map(p => [p.service.toLowerCase(), p]));
  const exceptions = new Map(
    input.exceptions
      .filter(e => isExceptionActive(e, input.now))
      .map(e => [e.service.toLowerCase(), e]),
  );
  const drift = new Map(
    classifyDrift(input).map(f => [f.service.toLowerCase(), f.kind]),
  );

  const pendingStatus = (key: string) => {
    const p = pending.get(key);
    return p ? { pendingStatus: p.status ?? ('MR_OPEN' as const) } : {};
  };

  const state = (key: string): ApiState => {
    const p = pending.get(key);
    if (p && p.status !== 'PENDING_APPROVAL') {
      return p.action === 'enable' ? 'PENDING_ENABLE' : 'PENDING_DISABLE';
    }
    return enabled.has(key) ? 'ENABLED' : 'DISABLED';
  };

  const entries = [...(input.catalog?.entries ?? [])].sort(
    (a, b) =>
      compareCodeUnits(a.category, b.category) ||
      compareCodeUnits(a.service, b.service),
  );
  const cataloged = new Set(entries.map(e => e.service.toLowerCase()));

  const rows: MergedApiRow[] = entries.map(entry => {
    const key = entry.service.toLowerCase();
    const isEnabled = enabled.has(key);
    const decision = pending.has(key)
      ? { action: 'none' as const, reason: 'pending' as const }
      : decide(entry, isEnabled, input);
    const exception = exceptions.get(key);
    return {
      service: entry.service,
      displayName: entry.displayName,
      category: entry.category,
      tier: entry.tier,
      state: state(key),
      ...decision,
      ...(drift.has(key) ? { drift: drift.get(key) } : {}),
      ...pendingStatus(key),
      ...(exception && entry.tier === 'restricted'
        ? {
            exception: exception.expiresAt
              ? { expiresAt: exception.expiresAt }
              : {},
          }
        : {}),
      // From the drift finding, so that the hint follows its environment scope and the ignored services.
      ...(drift.get(key) === 'LOCKED_DISABLED'
        ? { hint: 'locked-disabled' as const }
        : {}),
      ...(entry.description !== undefined
        ? { description: entry.description }
        : {}),
      ...(entry.costImpact ? { costImpact: entry.costImpact } : {}),
      dependencies: entry.dependencies ?? [],
      ...(entry.docsUrl ? { docsUrl: entry.docsUrl } : {}),
      ...(entry.approvalGuidance
        ? { approvalGuidance: entry.approvalGuidance }
        : {}),
    };
  });

  const uncataloged = [...new Set(input.enabledServices)]
    .filter(s => !cataloged.has(s.toLowerCase()))
    .sort();
  for (const service of uncataloged) {
    const key = service.toLowerCase();
    rows.push({
      service,
      displayName: service,
      category: '',
      tier: 'uncataloged',
      state: state(key),
      action: 'none',
      reason: 'uncataloged',
      ...(drift.has(key) ? { drift: drift.get(key) } : {}),
      ...pendingStatus(key),
      dependencies: [],
    });
  }
  return rows;
}
