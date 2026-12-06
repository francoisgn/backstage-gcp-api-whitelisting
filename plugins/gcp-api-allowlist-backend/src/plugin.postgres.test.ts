import { AuthorizeResult } from '@backstage/plugin-permission-common';
import {
  mockCredentials,
  mockServices,
  startTestBackend,
} from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import {
  createTestDatabase,
  describeWithPostgres,
} from './database/testDatabase';
import { TEST_CATALOG_YAML } from './database/testFixtures';
import { gcpApiAllowlistPlugin } from './plugin';

describeWithPostgres(
  'gcpApiAllowlistPlugin, configured (PostgreSQL 16)',
  () => {
    it('migrates, syncs the catalog on demand and serves the simulated switchboard', async () => {
      const { knex, drop } = await createTestDatabase();
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allowlist-'));
      const catalogFile = path.join(dir, 'catalog.yaml');
      fs.writeFileSync(catalogFile, TEST_CATALOG_YAML);
      try {
        const { server } = await startTestBackend({
          features: [
            gcpApiAllowlistPlugin,
            mockServices.database.factory({ knex }),
            mockServices.permissions.factory({ result: AuthorizeResult.ALLOW }),
            mockServices.httpAuth.factory({
              defaultCredentials: mockCredentials.user('user:default/dev'),
            }),
            catalogServiceMock.factory({
              entities: [
                {
                  apiVersion: 'backstage.io/v1alpha1',
                  kind: 'User',
                  metadata: { name: 'dev', namespace: 'default' },
                  spec: { profile: { email: 'dev@example.com' }, memberOf: [] },
                },
              ],
            }),
            mockServices.rootConfig.factory({
              data: {
                gcpApiAllowlist: {
                  simulated: true,
                  catalog: { source: 'local', filePath: catalogFile },
                  gitops: {
                    targetRepoUrl: 'https://git.example.com/infra/gcp',
                  },
                },
              },
            }),
          ],
        });

        const sync = await request(server).post(
          '/api/gcp-api-allowlist/v1/super/catalog/sync',
        );
        expect(sync.status).toBe(200);
        expect(sync.body).toMatchObject({ status: 'ran', outcome: 'ok' });

        const catalog = await request(server).get(
          '/api/gcp-api-allowlist/v1/catalog',
        );
        expect(catalog.body.catalog.entries).toHaveLength(4);

        const projects = await request(server).get(
          '/api/gcp-api-allowlist/v1/projects',
        );
        expect(projects.status).toBe(200);
        expect(projects.body.items.length).toBeGreaterThan(0);

        const id = projects.body.items[0].projectId;
        const apis = await request(server).get(
          `/api/gcp-api-allowlist/v1/projects/${id}/apis`,
        );
        expect(apis.status).toBe(200);
        expect(apis.body.status).toBe('ok');
        expect(
          apis.body.rows.find((r: any) => r.service === 'locked.googleapis.com')
            ?.state,
        ).toBe('ENABLED');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        await drop();
      }
    });
  },
);
