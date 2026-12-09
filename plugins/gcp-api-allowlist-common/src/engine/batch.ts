import type { ApiActionReason, MergedApiRow } from './merge';

/** A toggle staged in the switchboard. @public */
export interface StagedToggle {
  service: string;
  enable: boolean;
}

/** @public */
export type BatchRefusalReason =
  | ApiActionReason
  | 'unknown-service'
  | 'conflicting';

/** @public */
export interface BatchWarning {
  service: string;
  code: 'dependents-enabled' | 'missing-dependencies' | 'high-cost';
  /** The dependents (for `dependents-enabled`) or the missing dependencies (for `missing-dependencies`). */
  services?: string[];
}

/** @public */
export interface ToggleBatchDiff {
  /** True when the batch can be submitted: no refusal and at least one change. */
  ok: boolean;
  error?: 'empty-batch';
  apisToEnable: string[];
  apisToDisable: string[];
  /** `+n / -m`, as the review dialog shows it (spec §4.2). */
  summary: string;
  refusals: Array<{ service: string; reason: BatchRefusalReason }>;
  noOps: Array<{
    service: string;
    reason: 'already-enabled' | 'already-disabled';
  }>;
  warnings: BatchWarning[];
}

const byService = <T extends { service: string }>(a: T, b: T) => {
  if (a.service === b.service) return 0;
  return a.service < b.service ? -1 : 1;
};

/**
 * The batch a user is about to apply (spec §4.2 item 3), computed from the switchboard rows of
 * `mergeProjectApis` and the staged toggles: what changes, what is refused and why, what is already in that state,
 * and the dependency and cost warnings, evaluated on the state after the batch. Dependencies are never added
 * automatically. Pure; the backend runs it again on submission.
 *
 * @public
 */
export function diffToggleBatch(
  rows: readonly MergedApiRow[],
  staged: readonly StagedToggle[],
): ToggleBatchDiff {
  const rowOf = new Map(rows.map(r => [r.service.toLowerCase(), r]));
  const wanted = new Map<string, Set<boolean>>();
  for (const toggle of staged) {
    const key = toggle.service.toLowerCase();
    if (!wanted.has(key)) wanted.set(key, new Set());
    wanted.get(key)!.add(toggle.enable);
  }

  const refusals: ToggleBatchDiff['refusals'] = [];
  const noOps: ToggleBatchDiff['noOps'] = [];
  const toEnable: string[] = [];
  const toDisable: string[] = [];
  for (const [key, directions] of wanted) {
    const row = rowOf.get(key);
    if (!row) {
      refusals.push({ service: key, reason: 'unknown-service' });
      continue;
    }
    if (directions.size > 1) {
      refusals.push({ service: row.service, reason: 'conflicting' });
      continue;
    }
    const enable = [...directions][0];
    if (row.reason === 'pending') {
      refusals.push({ service: row.service, reason: 'pending' });
      continue;
    }
    const enabled = row.state === 'ENABLED';
    if (enable === enabled) {
      noOps.push({
        service: row.service,
        reason: enabled ? 'already-enabled' : 'already-disabled',
      });
      continue;
    }
    if (row.action !== 'toggle') {
      // A restricted API is enabled through an exception request, never in a self-service batch.
      refusals.push({
        service: row.service,
        reason: row.reason ?? 'restricted',
      });
      continue;
    }
    (enable ? toEnable : toDisable).push(row.service);
  }
  toEnable.sort();
  toDisable.sort();

  // The enabled set after the batch: live or pending enables, plus the batch's enables, minus its disables.
  const after = new Set(
    rows
      .filter(r => r.state === 'ENABLED' || r.state === 'PENDING_ENABLE')
      .map(r => r.service),
  );
  toEnable.forEach(s => after.add(s));
  toDisable.forEach(s => after.delete(s));

  const warnings: BatchWarning[] = [];
  for (const service of toDisable) {
    const dependents = rows
      .filter(r => after.has(r.service) && r.dependencies.includes(service))
      .map(r => r.service)
      .sort();
    if (dependents.length > 0) {
      warnings.push({
        service,
        code: 'dependents-enabled',
        services: dependents,
      });
    }
  }
  for (const service of toEnable) {
    const row = rowOf.get(service.toLowerCase())!;
    const missing = row.dependencies.filter(d => !after.has(d)).sort();
    if (missing.length > 0) {
      warnings.push({
        service,
        code: 'missing-dependencies',
        services: missing,
      });
    }
    if (row.costImpact === 'high') {
      warnings.push({ service, code: 'high-cost' });
    }
  }

  const empty = toEnable.length + toDisable.length === 0;
  return {
    ok: refusals.length === 0 && !empty,
    ...(empty ? { error: 'empty-batch' as const } : {}),
    apisToEnable: toEnable,
    apisToDisable: toDisable,
    summary: `+${toEnable.length} / -${toDisable.length}`,
    refusals: refusals.sort(byService),
    noOps: noOps.sort(byService),
    warnings,
  };
}
