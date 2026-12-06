import { parseDocument } from 'yaml';
import {
  API_TIERS,
  ApiTier,
  CatalogEntry,
  catalogSchema,
  DEPRECATED_CATALOG_API_VERSION,
  DEPRECATED_CATALOG_KIND,
} from '../contracts/catalog';
import { toContractIssues } from '../contracts/issues';

/**
 * A problem of a catalog text. `path` is a JSON pointer ('' for the root); `line` and `column` (1-based) are set
 * for YAML syntax errors. Never carries a value of the document.
 *
 * @public
 */
export interface CatalogIssue {
  code:
    | 'yaml-syntax'
    | 'schema'
    | 'duplicate-service'
    | 'unknown-dependency'
    | 'deprecated-alias';
  path: string;
  message: string;
  line?: number;
  column?: number;
}

/**
 * A validated catalog, ready for the engines: entries sorted by service.
 *
 * @public
 */
export interface LoadedCatalog {
  name: string;
  updatedAt?: string;
  entries: CatalogEntry[];
  countsByTier: Record<ApiTier, number>;
}

/** @public */
export type ParseCatalogResult =
  | { ok: true; catalog: LoadedCatalog; warnings: CatalogIssue[] }
  | { ok: false; issues: CatalogIssue[] };

/**
 * Parses and validates a catalog text (spec §4.1, ADR 0004): YAML syntax, the JSON Schema contract, then the rules
 * JSON Schema cannot express (each service once; each dependency names a catalog service). Pure.
 *
 * @public
 */
export function parseCatalog(text: string): ParseCatalogResult {
  // The message is the YAML error code only: the library's own message quotes the source text.
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    return {
      ok: false,
      issues: doc.errors.map(error => ({
        code: 'yaml-syntax' as const,
        path: '',
        message: error.code,
        line: error.linePos?.[0].line,
        column: error.linePos?.[0].col,
      })),
    };
  }

  const parsed = catalogSchema.safeParse(doc.toJS());
  if (!parsed.success) {
    return {
      ok: false,
      issues: toContractIssues(parsed.error).map(i => ({
        code: 'schema' as const,
        ...i,
      })),
    };
  }
  const catalog = parsed.data;

  const issues: CatalogIssue[] = [];
  const seen = new Set<string>();
  catalog.apis.forEach((api, index) => {
    const key = api.service.toLowerCase();
    if (seen.has(key)) {
      issues.push({
        code: 'duplicate-service',
        path: `/apis/${index}/service`,
        message: `service ${api.service} is listed more than once`,
      });
    }
    seen.add(key);
  });
  catalog.apis.forEach((api, index) => {
    (api.dependencies ?? []).forEach((dependency, d) => {
      if (!seen.has(dependency.toLowerCase())) {
        issues.push({
          code: 'unknown-dependency',
          path: `/apis/${index}/dependencies/${d}`,
          message: `dependency ${dependency} is not a service of the catalog`,
        });
      }
    });
  });
  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const warnings: CatalogIssue[] = [];
  if (catalog.apiVersion === DEPRECATED_CATALOG_API_VERSION) {
    warnings.push({
      code: 'deprecated-alias',
      path: '/apiVersion',
      message: `deprecated apiVersion, rename it to gcp-api-allowlist.backstage.io/v1`,
    });
  }
  if (catalog.kind === DEPRECATED_CATALOG_KIND) {
    warnings.push({
      code: 'deprecated-alias',
      path: '/kind',
      message: 'deprecated kind, rename it to ApiAllowlistCatalog',
    });
  }

  const countsByTier = Object.fromEntries(
    API_TIERS.map(tier => [tier, 0]),
  ) as Record<ApiTier, number>;
  for (const api of catalog.apis) {
    countsByTier[api.tier] += 1;
  }

  return {
    ok: true,
    warnings,
    catalog: {
      name: catalog.metadata.name,
      ...(catalog.metadata.updatedAt
        ? { updatedAt: catalog.metadata.updatedAt }
        : {}),
      entries: [...catalog.apis].sort((a, b) =>
        a.service < b.service ? -1 : 1,
      ),
      countsByTier,
    },
  };
}

/**
 * Result of a catalog load: the catalog now active, and what the new text produced.
 *
 * @public
 */
export interface CatalogLoadResult {
  /** `ok`: the new text is active. `kept-last-known-good`: it was invalid, the previous one stays active.
   * `invalid`: it was invalid and there is no previous one. */
  status: 'ok' | 'kept-last-known-good' | 'invalid';
  active?: LoadedCatalog;
  /** Errors of the new text; non-empty when it was rejected (the admin alert of spec §4.1). */
  issues: CatalogIssue[];
  warnings: CatalogIssue[];
}

/**
 * Loads a new catalog text over the last known good one: an invalid text never replaces a valid catalog
 * (spec §4.1). Pure.
 *
 * @public
 */
export function loadCatalog(
  text: string,
  lastKnownGood?: LoadedCatalog,
): CatalogLoadResult {
  const result = parseCatalog(text);
  if (result.ok) {
    return {
      status: 'ok',
      active: result.catalog,
      issues: [],
      warnings: result.warnings,
    };
  }
  return {
    status: lastKnownGood ? 'kept-last-known-good' : 'invalid',
    ...(lastKnownGood ? { active: lastKnownGood } : {}),
    issues: result.issues,
    warnings: [],
  };
}
