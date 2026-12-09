import {
  LoadedCatalog,
  parseCatalog,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';

export const TEST_CATALOG_YAML = `apiVersion: gcp-api-allowlist.gcp-backstage-plugins.github.io/v1alpha1
kind: ApiAllowlistCatalog
metadata:
  name: test
  updatedAt: "2026-12-01"
apis:
  - service: allowed.googleapis.com
    displayName: Allowed API
    category: Examples
    tier: allowed
    costImpact: low
  - service: forbidden.googleapis.com
    displayName: Forbidden API
    category: Examples
    tier: forbidden
  - service: locked.googleapis.com
    displayName: Locked API
    category: Examples
    tier: locked
  - service: restricted.googleapis.com
    displayName: Restricted API
    category: Examples
    tier: restricted
    approvalGuidance: Say why.
`;

/** A small valid catalog for backend tests: allowed, restricted, forbidden, locked. */
export function testCatalog(size = 4): LoadedCatalog {
  const result = parseCatalog(TEST_CATALOG_YAML);
  if (!result.ok) throw new Error('invalid test catalog');
  const entries = result.catalog.entries.slice(0, size);
  return { ...result.catalog, entries };
}
