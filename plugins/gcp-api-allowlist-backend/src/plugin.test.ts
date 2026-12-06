import { mockServices, startTestBackend } from '@backstage/backend-test-utils';
import request from 'supertest';
import { gcpApiAllowlistPlugin } from './plugin';

describe('gcpApiAllowlistPlugin', () => {
  it('registers under the id gcp-api-allowlist and answers GET /v1/health without credentials', async () => {
    const { server } = await startTestBackend({
      features: [gcpApiAllowlistPlugin],
    });

    const res = await request(server).get('/api/gcp-api-allowlist/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('logs one warning and still starts when there is no gcpApiAllowlist section', async () => {
    const logger = mockServices.logger.mock();
    await startTestBackend({
      features: [gcpApiAllowlistPlugin, logger.factory],
    });

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('not configured'),
    );
  });
});
