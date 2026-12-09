// Backend wiring of the GCP API allowlist plugin (New Backend System). Copy into packages/backend/src/index.ts.
// gcp-core comes first: the plugin uses its service (project resolver, Service Usage client, GitOps, ITSM).
import { createBackend } from '@backstage/backend-defaults';

const backend = createBackend();

// ... your existing plugins ...

// Shared foundation (SUITE.md §4). The optional gcp-core plugin serves the shared project picker.
backend.add(import('@gcp-backstage/backstage-plugin-gcp-core-backend'));
// The allowlist plugin: REST under /api/gcp-api-allowlist/v1.
backend.add(import('@gcp-backstage/backstage-plugin-gcp-api-allowlist-backend'));

// Optional: a custom GitOps patcher for a bespoke IaC layout (spec §5.1), in your own backend module:
//
// import { createBackendModule } from '@backstage/backend-plugin-api';
// import { gcpApiGitOpsPatcherExtensionPoint } from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-node';
//
// backend.add(
//   createBackendModule({
//     pluginId: 'gcp-api-allowlist',
//     moduleId: 'my-patcher',
//     register(reg) {
//       reg.registerInit({
//         deps: { patchers: gcpApiGitOpsPatcherExtensionPoint },
//         async init({ patchers }) {
//           patchers.addPatcher(myPatcher); // myPatcher implements GcpApiGitOpsPatcher
//         },
//       });
//     },
//   }),
// );

backend.start();
