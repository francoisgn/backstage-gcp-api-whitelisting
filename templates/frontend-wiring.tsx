// Frontend wiring of the GCP API allowlist plugin: the end-user page at /gcp-api-allowlist (project selector,
// switchboard, batch review and "Apply via GitOps", exception requests, change history).

// New frontend system (packages/app/src/App.tsx): plugins are discovered from the dependencies, or added explicitly.
// The plugin brings its API client (discovery + fetch) and its page.
import { createApp } from '@backstage/frontend-defaults';
import gcpApiAllowlistPlugin from '@gcp-backstage/backstage-plugin-gcp-api-allowlist';

export default createApp({
  features: [gcpApiAllowlistPlugin],
});

// Legacy frontend system (packages/app/src/App.tsx):
//
// import { GcpApiAllowlistPage } from '@gcp-backstage/backstage-plugin-gcp-api-allowlist';
// <Route path="/gcp-api-allowlist" element={<GcpApiAllowlistPage />} />
// (at another path, set gcpApiAllowlist.pagePath to it, so that merge request descriptions link the page)
//
// and in packages/app/src/plugins.ts (or the `plugins` of createApp), so that its API client is registered:
// export { gcpApiAllowlistLegacyPlugin } from '@gcp-backstage/backstage-plugin-gcp-api-allowlist';
