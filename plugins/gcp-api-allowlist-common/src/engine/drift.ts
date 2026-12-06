import type { LoadedCatalog } from './catalog';

/**
 * Drift kinds of spec §4.3, plus `LOCKED_DISABLED` for the `locked` tier (operator decision of 2026-12-06, #29).
 *
 * @public
 */
export type DriftKind =
  | 'FORBIDDEN_ENABLED'
  | 'UNAPPROVED_RESTRICTED'
  | 'LOCKED_DISABLED'
  | 'UNCATALOGED_ENABLED';

/** @public */
export type DriftSeverity = 'critical' | 'warning' | 'info';

/** Severity of each kind, spec §4.3: Critical, Warning, Info; `LOCKED_DISABLED` is a warning (#29). @public */
export const DRIFT_SEVERITY: Record<DriftKind, DriftSeverity> = {
  FORBIDDEN_ENABLED: 'critical',
  UNAPPROVED_RESTRICTED: 'warning',
  LOCKED_DISABLED: 'warning',
  UNCATALOGED_ENABLED: 'info',
};

/**
 * An approved exception for a restricted API on one project. Without `expiresAt` it does not expire.
 *
 * @public
 */
export interface ApiException {
  service: string;
  /** ISO 8601 date-time. The exception is active while `now` is strictly before it. */
  expiresAt?: string;
}

/** @public */
export interface DriftFinding {
  service: string;
  kind: DriftKind;
  severity: DriftSeverity;
}

/** @public */
export interface ClassifyDriftInput {
  /** Services enabled on the project (Service Usage, `state:ENABLED`). */
  enabledServices: readonly string[];
  /** The active catalog; without one, every enabled API is uncataloged. */
  catalog?: LoadedCatalog;
  /** Exceptions of this project. */
  exceptions: readonly ApiException[];
  now: Date;
  /** `driftScan.ignoreServices`: never reported. */
  ignoreServices?: readonly string[];
  /**
   * The project environment from gcp-core. A locked API limited to some `environments` is expected only there; with
   * the environment unknown, it is not reported.
   */
  environment?: string;
}

/** Whether an exception is active at `now` (expiry is exclusive). @public */
export function isExceptionActive(exception: ApiException, now: Date) {
  return (
    exception.expiresAt === undefined ||
    now.getTime() < Date.parse(exception.expiresAt)
  );
}

const SEVERITY_ORDER: Record<DriftSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * The drift findings of one project (spec §4.3): a forbidden API enabled (critical), a restricted API enabled
 * without an active exception (warning), a `locked` API disabled where it applies (warning, #29), an enabled API
 * absent from the catalog (info). No other disabled API drifts. Sorted by severity, then service. Pure.
 *
 * @public
 */
export function classifyDrift(input: ClassifyDriftInput): DriftFinding[] {
  const ignored = new Set(
    (input.ignoreServices ?? []).map(s => s.toLowerCase()),
  );
  const tiers = new Map(
    (input.catalog?.entries ?? []).map(e => [e.service.toLowerCase(), e.tier]),
  );
  const excepted = new Set(
    input.exceptions
      .filter(e => isExceptionActive(e, input.now))
      .map(e => e.service.toLowerCase()),
  );

  const findings: DriftFinding[] = [];
  for (const service of new Set(input.enabledServices)) {
    const key = service.toLowerCase();
    if (ignored.has(key)) continue;
    const tier = tiers.get(key);
    let kind: DriftKind | undefined;
    if (tier === undefined) kind = 'UNCATALOGED_ENABLED';
    else if (tier === 'forbidden') kind = 'FORBIDDEN_ENABLED';
    else if (tier === 'restricted' && !excepted.has(key))
      kind = 'UNAPPROVED_RESTRICTED';
    if (kind) findings.push({ service, kind, severity: DRIFT_SEVERITY[kind] });
  }
  const enabled = new Set(input.enabledServices.map(s => s.toLowerCase()));
  for (const entry of input.catalog?.entries ?? []) {
    const key = entry.service.toLowerCase();
    if (entry.tier !== 'locked' || enabled.has(key) || ignored.has(key)) {
      continue;
    }
    const applies =
      entry.environments === undefined ||
      (input.environment !== undefined &&
        entry.environments.includes(input.environment));
    if (applies) {
      findings.push({
        service: entry.service,
        kind: 'LOCKED_DISABLED',
        severity: DRIFT_SEVERITY.LOCKED_DISABLED,
      });
    }
  }
  return findings.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.service < b.service ? -1 : 1),
  );
}
