import { z } from 'zod';

/**
 * `apiVersion` of the allowlist catalog (ADR 0004, proposed). The spec's original name is accepted as a deprecated
 * alias, see {@link DEPRECATED_CATALOG_API_VERSION}.
 *
 * @public
 */
export const CATALOG_API_VERSION = 'gcp-api-allowlist.backstage.io/v1';
/** @public */
export const CATALOG_KIND = 'ApiAllowlistCatalog';
/**
 * Deprecated aliases of the spec as received (`docs/spec/gcp-api-allowlist-spec.md` §4.1), read for backward
 * compatibility; the loader reports a `deprecated-alias` warning (ADR 0004, operator decision D6).
 *
 * @public
 */
export const DEPRECATED_CATALOG_API_VERSION =
  'gcp-api-whitelist.backstage.io/v1';
/** @public */
export const DEPRECATED_CATALOG_KIND = 'ApiWhitelistCatalog';

/**
 * Governance tiers. `locked`: enabled by the platform baseline, never toggled by self-service (ADR 0004, proposed).
 *
 * @public
 */
export const API_TIERS = [
  'allowed',
  'restricted',
  'forbidden',
  'locked',
] as const;
/** @public */
export type ApiTier = (typeof API_TIERS)[number];

/** @public */
export const COST_IMPACTS = ['low', 'medium', 'high'] as const;
/** @public */
export type CostImpact = (typeof COST_IMPACTS)[number];

// A Google API service name is a DNS name, such as `bigquery.googleapis.com` (the `config.name` of a Service, "the
// DNS address at which this service is available":
// https://docs.cloud.google.com/service-usage/docs/reference/rest/v1/services). Lower case: Service Usage returns
// lower-case names, and the catalog is compared to them exactly.
const SERVICE_NAME =
  /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Whether a text is a valid service name (a lower-case DNS name such as `bigquery.googleapis.com`), the only form
 * the plugin ever writes into an IaC file.
 *
 * @public
 */
export function isServiceName(value: string): boolean {
  return SERVICE_NAME.test(value);
}

const serviceName = z
  .string()
  .regex(SERVICE_NAME)
  .describe(
    'Service name as Service Usage reports it, a lower-case DNS name such as "bigquery.googleapis.com".',
  );

const nonEmpty = z.string().min(1);

/**
 * One API of the catalog.
 *
 * @public
 */
export const catalogEntrySchema = z
  .strictObject({
    service: serviceName,
    displayName: nonEmpty.describe('Name shown to users.'),
    category: nonEmpty.describe(
      'Group of the switchboard, such as "Data & Analytics".',
    ),
    tier: z
      .enum(API_TIERS)
      .describe(
        'allowed: self-service switch. restricted: exception request and admin approval before the merge request. forbidden: locked off. locked: enabled by the platform baseline, never toggled by self-service.',
      ),
    description: z.string().optional(),
    environments: z
      .array(nonEmpty)
      .optional()
      .describe(
        'Environments where the API may be enabled, compared exactly to the project environment from gcp-core. Omitted: every environment.',
      ),
    costImpact: z.enum(COST_IMPACTS).optional(),
    dependencies: z
      .array(serviceName)
      .optional()
      .describe(
        'Services this API needs. Used for warnings only; each must be a service of this catalog.',
      ),
    docsUrl: z
      .string()
      .regex(/^https:\/\/\S+$/)
      .optional()
      .describe('HTTPS link to the documentation of the API.'),
    approvalGuidance: z
      .string()
      .optional()
      .describe(
        'Shown in the exception request form of a restricted API: what the requester must justify.',
      ),
  })
  .describe('One API of the catalog.');

/** @public */
export type CatalogEntry = z.infer<typeof catalogEntrySchema>;

/**
 * The allowlist catalog, a YAML file in the adopter's Git repository (spec §4.1).
 *
 * @public
 */
export const catalogSchema = z
  .strictObject({
    apiVersion: z
      .enum([CATALOG_API_VERSION, DEPRECATED_CATALOG_API_VERSION])
      .describe(
        `"${CATALOG_API_VERSION}"; "${DEPRECATED_CATALOG_API_VERSION}" is a deprecated alias.`,
      ),
    kind: z
      .enum([CATALOG_KIND, DEPRECATED_CATALOG_KIND])
      .describe(
        `"${CATALOG_KIND}"; "${DEPRECATED_CATALOG_KIND}" is a deprecated alias.`,
      ),
    metadata: z.strictObject({
      name: nonEmpty,
      updatedAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('Date of the last change, YYYY-MM-DD.'),
      description: z.string().optional(),
    }),
    apis: z.array(catalogEntrySchema),
  })
  .meta({
    title: 'GCP API allowlist catalog',
    description:
      'The allowlist catalog of the GCP API allowlist plugin for Backstage: which Google Cloud APIs are allowed, restricted, forbidden or locked. Unknown properties are rejected, so that a typo fails in your CI. Not expressible in JSON Schema, enforced by the plugin loader: each service is listed once (compared case-insensitively), and each dependency names a service of the catalog.',
  });

/** @public */
export type Catalog = z.infer<typeof catalogSchema>;
