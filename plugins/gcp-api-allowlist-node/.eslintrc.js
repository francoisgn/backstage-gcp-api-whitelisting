// Import boundary (ADR 0001): the backend side never imports the frontend or browser-side Backstage packages; it
// shares types and pure engines through the `-common` package.
const boundary = require('../../scripts/eslint-import-boundary.cjs');

module.exports = boundary(__dirname, [
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist-backend',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist-backend/**',
  '@gcp-backstage/backstage-plugin-gcp-api-allowlist/**',
  '@backstage/core-*',
  '@backstage/core-*/**',
  '@backstage/frontend-*',
  '@backstage/frontend-*/**',
  '@backstage/plugin-*-react',
  '@backstage/plugin-*-react/**',
]);
