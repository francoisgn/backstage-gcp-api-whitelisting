import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import {
  GCP_API_ALLOWLIST_CONFIG_ROOT,
  GCP_API_ALLOWLIST_PLUGIN_ID,
} from '@belayline/backstage-plugin-gcp-api-allowlist-common';
import { Router } from 'express';

/**
 * Backend plugin of the GCP API allowlist (New Backend System). REST base `/api/gcp-api-allowlist/v1` (SUITE §5).
 * The routes, the catalog sync and the drift job arrive with LOT-001.
 *
 * @public
 */
export const gcpApiAllowlistPlugin = createBackendPlugin({
  pluginId: GCP_API_ALLOWLIST_PLUGIN_ID,
  register(env) {
    env.registerInit({
      deps: {
        httpRouter: coreServices.httpRouter,
        config: coreServices.rootConfig,
        logger: coreServices.logger,
      },
      async init({ httpRouter, config, logger }) {
        if (!config.has(GCP_API_ALLOWLIST_CONFIG_ROOT)) {
          logger.warn(
            `${GCP_API_ALLOWLIST_CONFIG_ROOT} is not configured: the plugin starts and does nothing until the section exists`,
          );
        }
        const router = Router();
        router.get('/v1/health', (_req, res) => {
          res.json({ status: 'ok' });
        });
        httpRouter.use(router);
        httpRouter.addAuthPolicy({
          path: '/v1/health',
          allow: 'unauthenticated',
        });
      },
    });
  },
});
