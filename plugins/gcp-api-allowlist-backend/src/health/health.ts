import type { GcpProjectAccessResolver } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import type { CatalogSnapshot } from '../catalog/catalogSync';

export type DatabaseCheck = 'ok' | 'unreachable';
export type CatalogCheck = 'ok' | 'missing' | 'stale';
export type ResolverCheck = 'ok' | 'failing' | 'unknown';

/**
 * Body of the public `GET /v1/health`: gcp-core's `HealthResponse` (status, shadowMode, modes) plus one code per
 * check. Codes only: no message, host, project or error text, since the route needs no credentials.
 */
export interface AllowlistHealth {
  status: 'ok' | 'degraded';
  shadowMode: boolean;
  modes: Record<string, string>;
  checks: {
    database?: DatabaseCheck;
    catalog?: CatalogCheck;
    resolver?: ResolverCheck;
  };
}

/**
 * Degraded (issue #10, #11) when the database was unreachable at start, when no catalog is active, when the last
 * catalog sync did not activate the source's catalog (invalid, source error, last known good kept), or while the
 * last call to the gcp-core project resolver failed.
 */
export function healthReport(input: {
  database: DatabaseCheck;
  catalog?: CatalogSnapshot;
  resolver?: ResolverCheck;
  shadowMode: boolean;
  modes: Record<string, string>;
}): AllowlistHealth {
  const checks: AllowlistHealth['checks'] = { database: input.database };
  if (input.database === 'ok') {
    const snapshot = input.catalog ?? {};
    const attempt = snapshot.lastAttempt?.status;
    if (!snapshot.catalog) checks.catalog = 'missing';
    else if (attempt === undefined || attempt === 'ok') checks.catalog = 'ok';
    else checks.catalog = 'stale';
    checks.resolver = input.resolver ?? 'unknown';
  }
  const degraded =
    checks.database !== 'ok' ||
    checks.catalog !== 'ok' ||
    checks.resolver === 'failing';
  return {
    status: degraded ? 'degraded' : 'ok',
    shadowMode: input.shadowMode,
    modes: input.modes,
    checks,
  };
}

/** Remembers the last outcome of the project resolver; `trackResolver` wraps gcp-core's resolver without changing it. */
export function createHealthState() {
  let resolver: ResolverCheck | undefined;

  async function track<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const result = await fn();
      resolver = 'ok';
      return result;
    } catch (error) {
      resolver = 'failing';
      throw error;
    }
  }

  return {
    resolver: () => resolver,
    trackResolver(inner: GcpProjectAccessResolver): GcpProjectAccessResolver {
      return {
        id: inner.id,
        listUserProjects: (...args) =>
          track(() => inner.listUserProjects(...args)),
        checkProjectAccess: (...args) =>
          track(() => inner.checkProjectAccess(...args)),
        ...(inner.invalidate
          ? { invalidate: (email?: string) => inner.invalidate?.(email) }
          : {}),
      };
    },
  };
}
