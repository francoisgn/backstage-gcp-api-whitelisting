import { parseCatalog } from './catalog';
import type { LoadedCatalog } from './catalog';

/** Builds a catalog for tests from compact entries (test support, not exported by the package). */
export function testCatalog(
  apis: Array<{
    service: string;
    tier: string;
    category?: string;
    environments?: string[];
    dependencies?: string[];
    costImpact?: string;
  }>,
): LoadedCatalog {
  const yaml = [
    'apiVersion: gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1',
    'kind: ApiAllowlistCatalog',
    'metadata:',
    '  name: test',
    `apis: ${JSON.stringify(
      apis.map(a => ({
        displayName: a.service,
        category: 'Examples',
        ...a,
      })),
    )}`,
  ].join('\n');
  const result = parseCatalog(yaml);
  if (!result.ok) {
    throw new Error(`invalid test catalog: ${JSON.stringify(result.issues)}`);
  }
  return result.catalog;
}
