import { gcpApiAllowlistPlugin } from './plugin';
import defaultExport from './index';

describe('gcp-api-allowlist frontend plugin', () => {
  it('is the default export, with the plugin id gcp-api-allowlist', () => {
    expect(defaultExport).toBe(gcpApiAllowlistPlugin);
    expect(gcpApiAllowlistPlugin.pluginId).toBe('gcp-api-allowlist');
  });
});
