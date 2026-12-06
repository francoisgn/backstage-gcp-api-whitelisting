// Import boundary (ADR 0001): `-common` is isomorphic. It imports no Backstage backend or frontend package and none
// of the other packages of this plugin. Only `@backstage/plugin-*-common` (role `common-library`) is isomorphic,
// so every `@backstage/plugin-*` is forbidden except `-common`, and the backend, node and react suffixes are
// forbidden again after the exception.
const boundary = require('../../scripts/eslint-import-boundary.cjs');

module.exports = boundary(__dirname, [
  '@belayline/backstage-plugin-gcp-api-allowlist',
  '@belayline/backstage-plugin-gcp-api-allowlist/**',
  '@belayline/backstage-plugin-gcp-api-allowlist-backend',
  '@belayline/backstage-plugin-gcp-api-allowlist-backend/**',
  '@belayline/backstage-plugin-gcp-api-allowlist-node',
  '@belayline/backstage-plugin-gcp-api-allowlist-node/**',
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
  'node:*',
]);
