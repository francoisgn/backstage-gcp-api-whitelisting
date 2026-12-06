import { createExtensionPoint } from '@backstage/backend-plugin-api';
import type { GcpApiGitOpsPatcher } from './types';

/**
 * Registers custom GitOps patchers (spec §5.1), selected by `gcpApiAllowlist.gitops.patcher`. Reachable only from
 * a backend module of the `gcp-api-allowlist` plugin
 * (https://backstage.io/docs/backend-system/architecture/extension-points).
 *
 * @public
 */
export interface GcpApiGitOpsPatcherExtensionPoint {
  addPatcher(patcher: GcpApiGitOpsPatcher): void;
}

/** @public */
export const gcpApiGitOpsPatcherExtensionPoint =
  createExtensionPoint<GcpApiGitOpsPatcherExtensionPoint>({
    id: 'gcp-api-allowlist.gitops-patchers',
  });
