import { testCatalog } from '../database/testFixtures';
import { createSimulatedCatalogServiceUsage } from './simulatedServiceUsage';

describe('createSimulatedCatalogServiceUsage', () => {
  const client = createSimulatedCatalogServiceUsage(() => testCatalog());

  it('gives the same services for the same project id, every time', async () => {
    const a = await client.listEnabledServices('demo-project-1');
    expect(await client.listEnabledServices('demo-project-1')).toEqual(a);
    expect(a).toEqual([...a].sort());
  });

  it('always enables the locked services and one uncataloged service', async () => {
    const services = await client.listEnabledServices('demo-project-2');
    expect(services).toContain('locked.googleapis.com');
    expect(services).toContain('logging.googleapis.com');
  });

  it('enables services on a project and lists them afterwards', async () => {
    await client.enableService('demo-project-3', 'allowed.googleapis.com');
    expect(await client.listEnabledServices('demo-project-3')).toContain(
      'allowed.googleapis.com',
    );
  });
});
