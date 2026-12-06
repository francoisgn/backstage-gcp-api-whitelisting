// Frontend wiring of the GCP API allowlist plugin. The pages arrive with LOT-002; this template is updated then.

// New frontend system (packages/app/src/App.tsx): plugins are discovered from the dependencies, or added explicitly.
import { createApp } from '@backstage/frontend-defaults';
import gcpApiAllowlistPlugin from '@belayline/backstage-plugin-gcp-api-allowlist';

export default createApp({
  features: [gcpApiAllowlistPlugin],
});

// Legacy frontend system (packages/app/src/App.tsx), once LOT-002 ships the legacy export:
//
// import { GcpApiAllowlistPage } from '@belayline/backstage-plugin-gcp-api-allowlist';
// <Route path="/gcp-api-allowlist" element={<GcpApiAllowlistPage />} />
