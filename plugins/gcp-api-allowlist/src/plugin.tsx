import {
  createApiFactory,
  createPlugin,
  createRoutableExtension,
  createRouteRef as createLegacyRouteRef,
  discoveryApiRef,
  fetchApiRef,
} from '@backstage/core-plugin-api';
import {
  ApiBlueprint,
  createFrontendPlugin,
  createRouteRef,
  PageBlueprint,
} from '@backstage/frontend-plugin-api';
import {
  GCP_API_ALLOWLIST_PAGE_PATH,
  GCP_API_ALLOWLIST_PLUGIN_ID,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import {
  GcpApiAllowlistClient,
  gcpApiAllowlistApiRef,
} from './api/AllowlistClient';

/** The page path in both frontend systems. */
export const GCP_API_ALLOWLIST_PATH = GCP_API_ALLOWLIST_PAGE_PATH;

const apiFactory = createApiFactory({
  api: gcpApiAllowlistApiRef,
  deps: { discoveryApi: discoveryApiRef, fetchApi: fetchApiRef },
  factory: ({ discoveryApi, fetchApi }) =>
    new GcpApiAllowlistClient({ discoveryApi, fetchApi }),
});

/** Route of the end-user page (new frontend system). @public */
export const rootRouteRef = createRouteRef();

const allowlistApi = ApiBlueprint.make({
  params: defineParams => defineParams(apiFactory),
});

const allowlistPage = PageBlueprint.make({
  params: {
    path: GCP_API_ALLOWLIST_PATH,
    title: 'GCP API allowlist',
    routeRef: rootRouteRef,
    noHeader: true,
    loader: () =>
      import('./components/AllowlistPage').then(m => <m.AllowlistPage />),
  },
});

/**
 * Frontend plugin of the GCP API allowlist (new frontend system): the API client and the end-user page at
 * `/gcp-api-allowlist`.
 *
 * @public
 */
export const gcpApiAllowlistPlugin = createFrontendPlugin({
  pluginId: GCP_API_ALLOWLIST_PLUGIN_ID,
  info: { packageJson: () => import('../package.json') },
  routes: { root: rootRouteRef },
  extensions: [allowlistApi, allowlistPage],
});

const legacyRootRouteRef = createLegacyRouteRef({
  id: GCP_API_ALLOWLIST_PLUGIN_ID,
});

/**
 * The same plugin for apps still on the legacy frontend system (SUITE.md §3): register the plugin, then mount
 * `<GcpApiAllowlistPage />` on a route.
 *
 * @public
 */
export const gcpApiAllowlistLegacyPlugin = createPlugin({
  id: GCP_API_ALLOWLIST_PLUGIN_ID,
  apis: [apiFactory],
  routes: { root: legacyRootRouteRef },
});

/**
 * The end-user page for the legacy frontend system.
 *
 * @public
 */
export const GcpApiAllowlistPage = gcpApiAllowlistLegacyPlugin.provide(
  createRoutableExtension({
    name: 'GcpApiAllowlistPage',
    component: () =>
      import('./components/AllowlistPage').then(m => m.AllowlistPage),
    mountPoint: legacyRootRouteRef,
  }),
);
