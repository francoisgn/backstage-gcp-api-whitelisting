import { createFrontendPlugin } from '@backstage/frontend-plugin-api';
import { GCP_API_ALLOWLIST_PLUGIN_ID } from '@belayline/backstage-plugin-gcp-api-allowlist-common';

/**
 * Frontend plugin of the GCP API allowlist (new frontend system). Pages arrive with LOT-002.
 *
 * @public
 */
export const gcpApiAllowlistPlugin = createFrontendPlugin({
  pluginId: GCP_API_ALLOWLIST_PLUGIN_ID,
  info: { packageJson: () => import('../package.json') },
  extensions: [],
});
