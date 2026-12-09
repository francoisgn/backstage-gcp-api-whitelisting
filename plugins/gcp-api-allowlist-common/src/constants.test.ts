import {
  GCP_API_ALLOWLIST_CONFIG_ROOT,
  GCP_API_ALLOWLIST_PAGE_PATH,
  GCP_API_ALLOWLIST_PLUGIN_ID,
} from './constants';

describe('constants', () => {
  it('names the plugin and its configuration root (operator decision D6)', () => {
    expect(GCP_API_ALLOWLIST_PLUGIN_ID).toBe('gcp-api-allowlist');
    expect(GCP_API_ALLOWLIST_CONFIG_ROOT).toBe('gcpApiAllowlist');
    expect(GCP_API_ALLOWLIST_PAGE_PATH).toBe('/gcp-api-allowlist');
  });
});
