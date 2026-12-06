import type { Config } from '@backstage/config';
import { GCP_API_ALLOWLIST_CONFIG_ROOT } from '@belayline/backstage-plugin-gcp-api-allowlist-common';
import { z } from 'zod';

// Links are HTTPS only (SUITE.md §5).
const https = z.string().regex(/^https:\/\/\S+$/, 'must be an https:// URL');

const schema = z.strictObject({
  shadowMode: z.boolean().default(true),
  simulated: z.boolean().default(false),
  catalog: z
    .strictObject({
      source: z.enum(['git', 'local']).default('git'),
      url: https.optional(),
      branch: z.string().min(1).default('main'),
      filePath: z.string().min(1).optional(),
      syncScheduleCron: z.string().min(1).default('*/30 * * * *'),
    })
    .prefault({}),
  gitops: z
    .strictObject({
      targetRepoUrl: https.optional(),
      targetBranch: z.string().min(1).default('main'),
      patcher: z.string().min(1).default('tfvars-list'),
      filePathTemplate: z
        .string()
        .min(1)
        .default('projects/{environment}/{projectId}/apis.auto.tfvars'),
      variableName: z.string().min(1).default('activate_apis'),
      autoMergeAllowedTier: z.boolean().default(false),
      branchPrefix: z.string().min(1).default('backstage/api-allowlist'),
    })
    .prefault({}),
  itsm: z
    .strictObject({
      recordSelfServiceChanges: z.boolean().default(true),
      recordExceptionDecisions: z.boolean().default(true),
    })
    .prefault({}),
  driftScan: z
    .strictObject({
      enabled: z.boolean().default(true),
      scheduleCron: z.string().min(1).default('0 4 * * *'),
      ignoreServices: z.array(z.string()).default([]),
    })
    .prefault({}),
});

/** The validated `gcpApiAllowlist` section, defaults applied (config.d.ts). */
export type AllowlistSettings = z.output<typeof schema> & {
  /** False when the section is absent: the plugin serves only its health route. */
  configured: boolean;
};

/**
 * Reads and validates `gcpApiAllowlist`. Throws an error naming each invalid key (never its value) so that a
 * misconfiguration fails at start, not at the first request.
 */
export function readAllowlistConfig(root: Config): AllowlistSettings {
  const section = root.getOptional(GCP_API_ALLOWLIST_CONFIG_ROOT);
  const parsed = schema.safeParse(section ?? {});
  if (!parsed.success) {
    const keys = parsed.error.issues.map(issue =>
      [GCP_API_ALLOWLIST_CONFIG_ROOT, ...issue.path.map(String)].join('.'),
    );
    throw new Error(`Invalid configuration: ${[...new Set(keys)].join(', ')}`);
  }
  return { configured: section !== undefined, ...parsed.data };
}
