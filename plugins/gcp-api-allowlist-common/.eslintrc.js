// Import boundary (ADR 0001): `-common` is isomorphic. It imports no Backstage backend or frontend package and none
// of the other packages of this plugin. Only `@backstage/plugin-*-common` (role `common-library`) is isomorphic,
// so every `@backstage/plugin-*` is forbidden except `-common`, and the backend, node and react suffixes are
// forbidden again after the exception.
const boundary = require('../../scripts/eslint-import-boundary.cjs');

module.exports = boundary(__dirname, [
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist/**',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist-backend',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist-backend/**',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist-node',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist-node/**',
  '@backstage/backend-*',
  '@backstage/backend-*/**',
  '@backstage/plugin-*',
  '@backstage/plugin-*/**',
  '!@backstage/plugin-*-common',
  '!@backstage/plugin-*-common/**',
  '@backstage/plugin-*-backend',
  '@backstage/plugin-*-backend/**',
  '@backstage/plugin-*-node',
  '@backstage/plugin-*-node/**',
  '@backstage/core-*',
  '@backstage/core-*/**',
  '@backstage/frontend-*',
  '@backstage/frontend-*/**',
  '@backstage/plugin-*-react',
  '@backstage/plugin-*-react/**',
  'express',
  'express/**',
]);
