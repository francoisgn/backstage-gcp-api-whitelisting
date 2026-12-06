import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import {
  GCP_API_ALLOWLIST_CONFIG_ROOT,
  GCP_API_ALLOWLIST_PLUGIN_ID,
  gcpApiAllowlistPermissions,
} from '@belayline/backstage-plugin-gcp-api-allowlist-common';
import {
  BUILT_IN_PATCHER_IDS,
  BuiltInPatcherId,
  createBuiltInPatcher,
  GcpApiGitOpsPatcher,
  gcpApiGitOpsPatcherExtensionPoint,
} from '@belayline/backstage-plugin-gcp-api-allowlist-node';
import { GcpCoreError } from '@belayline/backstage-plugin-gcp-core-common';
import {
  createDatabaseAuditLog,
  createSimulatedGitOpsProvider,
  createSimulatedItsmHook,
  createUserIdentityResolver,
  gcpCoreServiceRef,
  withAdvisoryLock,
} from '@belayline/backstage-plugin-gcp-core-node';
import { Router } from 'express';
import { createCatalogSync } from './catalog/catalogSync';
import {
  CatalogSource,
  createGitCatalogSource,
  createLocalCatalogSource,
  repositoryFromUrl,
} from './catalog/sources';
import { createHistoryTracker } from './changes/history';
import { createExceptionRequester } from './changes/requestException';
import { ChangeLock, createChangeSubmitter } from './changes/submitChanges';
import { readAllowlistConfig } from './config';
import { runLockedJob } from './database/jobs';
import { AUDIT_LOG_TABLE, migrateDatabase } from './database/migrations';
import { createStores } from './database/stores';
import { createProjectApiReader } from './projects/projectApis';
import { createSimulatedCatalogServiceUsage } from './projects/simulatedServiceUsage';
import { createApiRouter } from './router/router';

/**
 * Backend plugin of the GCP API allowlist (New Backend System). REST base `/api/gcp-api-allowlist/v1` (SUITE §5).
 * Without a `gcpApiAllowlist` section it serves only `GET /v1/health`.
 *
 * @public
 */
export const gcpApiAllowlistPlugin = createBackendPlugin({
  pluginId: GCP_API_ALLOWLIST_PLUGIN_ID,
  register(env) {
    const customPatchers = new Map<string, GcpApiGitOpsPatcher>();
    env.registerExtensionPoint(gcpApiGitOpsPatcherExtensionPoint, {
      addPatcher(patcher) {
        if (customPatchers.has(patcher.id)) {
          throw new Error(`GitOps patcher ${patcher.id} is already registered`);
        }
        customPatchers.set(patcher.id, patcher);
      },
    });

    env.registerInit({
      deps: {
        httpRouter: coreServices.httpRouter,
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        database: coreServices.database,
        scheduler: coreServices.scheduler,
        permissions: coreServices.permissions,
        permissionsRegistry: coreServices.permissionsRegistry,
        httpAuth: coreServices.httpAuth,
        userInfo: coreServices.userInfo,
        auth: coreServices.auth,
        catalog: catalogServiceRef,
        gcpCore: gcpCoreServiceRef,
      },
      async init(deps) {
        const { httpRouter, config, logger } = deps;
        const health = Router();
        health.get('/v1/health', (_req, res) => {
          res.json({ status: 'ok' });
        });
        httpRouter.use(health);
        httpRouter.addAuthPolicy({
          path: '/v1/health',
          allow: 'unauthenticated',
        });

        const settings = readAllowlistConfig(config);
        if (!settings.configured) {
          logger.warn(
            `${GCP_API_ALLOWLIST_CONFIG_ROOT} is not configured: the plugin starts and does nothing until the section exists`,
          );
          return;
        }

        deps.permissionsRegistry.addPermissions(gcpApiAllowlistPermissions);
        const knex = await deps.database.getClient();
        await migrateDatabase(knex);
        const stores = createStores(knex);
        const audit = createDatabaseAuditLog({ knex, table: AUDIT_LOG_TABLE });
        const shadowMode =
          settings.shadowMode || deps.gcpCore.settings.shadowMode;
        const gitops = settings.simulated
          ? createSimulatedGitOpsProvider({ shadowMode })
          : deps.gcpCore.gitops;
        const itsm = settings.simulated
          ? createSimulatedItsmHook()
          : deps.gcpCore.itsm;

        const source = catalogSource(settings, gitops);
        const catalogSync = createCatalogSync({
          source,
          store: stores.catalog,
          logger,
        });
        await catalogSync.restore();
        const syncCatalog = () =>
          runLockedJob({
            knex,
            jobs: stores.jobs,
            job: 'catalog-sync',
            run: async () => {
              const attempt = await catalogSync.syncOnce();
              return {
                outcome: attempt.status,
                details: { issues: attempt.issues.length },
              };
            },
          });
        await deps.scheduler.scheduleTask({
          id: `${GCP_API_ALLOWLIST_PLUGIN_ID}-catalog-sync`,
          frequency: { cron: settings.catalog.syncScheduleCron },
          timeout: { minutes: 5 },
          initialDelay: { seconds: 5 },
          fn: async () => {
            await syncCatalog();
          },
        });

        const reader = createProjectApiReader({
          projects: deps.gcpCore.projects,
          serviceUsage: settings.simulated
            ? createSimulatedCatalogServiceUsage(
                () => catalogSync.current().catalog,
              )
            : deps.gcpCore.clients.serviceUsage,
          catalog: () => catalogSync.current().catalog,
          openChanges: id => stores.changes.listOpen(id),
          activeExceptions: (id, now) => stores.exceptions.listActive(id, now),
          ignoreServices: settings.driftScan.ignoreServices,
        });

        const patcherId = settings.gitops.patcher;
        const patcher =
          customPatchers.get(patcherId) ??
          ((BUILT_IN_PATCHER_IDS as readonly string[]).includes(patcherId)
            ? createBuiltInPatcher(
                patcherId as BuiltInPatcherId,
                settings.gitops,
              )
            : undefined);
        if (!patcher) {
          throw new Error(
            `Invalid configuration: ${GCP_API_ALLOWLIST_CONFIG_ROOT}.gitops.patcher names no registered patcher`,
          );
        }
        // One submission at a time per project, across replicas (duplicate check and write are atomic).
        const lock: ChangeLock = (projectId, fn) =>
          withAdvisoryLock(
            knex,
            `${GCP_API_ALLOWLIST_PLUGIN_ID}:changes:${projectId}`,
            fn,
          );
        const targetRepoUrl = settings.gitops.targetRepoUrl;
        if (settings.gitops.autoMergeAllowedTier) {
          // gcp-core's GitOpsChangeRequestInput has no auto-merge option at the pinned commit (docs/DECISIONS.md, the
          // LOT-002 auto-merge decision): merge requests are left for the normal review.
          logger.warn(
            `${GCP_API_ALLOWLIST_CONFIG_ROOT}.gitops.autoMergeAllowedTier is not supported yet: merge requests are left for review`,
          );
        }
        const submitter = targetRepoUrl
          ? createChangeSubmitter({
              reader,
              changes: stores.changes,
              gitops,
              itsm,
              audit,
              logger,
              patcher,
              lock,
              settings: {
                repository: repositoryFromUrl(targetRepoUrl),
                targetBranch: settings.gitops.targetBranch,
                branchPrefix: settings.gitops.branchPrefix,
                shadowMode,
                recordInItsm: settings.itsm.recordSelfServiceChanges,
              },
            })
          : {
              submit: async () => {
                throw new GcpCoreError(
                  'CONFIG_INVALID',
                  `${GCP_API_ALLOWLIST_CONFIG_ROOT}.gitops.targetRepoUrl is not configured`,
                );
              },
            };

        httpRouter.use(
          createApiRouter({
            httpAuth: deps.httpAuth,
            permissions: deps.permissions,
            identity: createUserIdentityResolver({
              userInfo: deps.userInfo,
              catalog: deps.catalog,
              auth: deps.auth,
            }),
            reader,
            submitter,
            exceptions: createExceptionRequester({
              reader,
              changes: stores.changes,
              audit,
              lock,
            }),
            history: createHistoryTracker({
              changes: stores.changes,
              gitops,
              repository: targetRepoUrl
                ? repositoryFromUrl(targetRepoUrl)
                : undefined,
              logger,
            }).list,
            shadowMode,
            catalog: () => catalogSync.current(),
            syncCatalog,
            refreshCatalog: () => catalogSync.refresh(),
            logger,
          }),
        );
        logger.info(
          `${GCP_API_ALLOWLIST_PLUGIN_ID} started (shadow mode ${
            shadowMode ? 'on' : 'off'
          }, catalog from ${source.describe()}, patcher ${patcher.id})`,
        );
      },
    });
  },
});

function catalogSource(
  settings: ReturnType<typeof readAllowlistConfig>,
  gitops: Parameters<typeof createGitCatalogSource>[0]['gitops'],
): CatalogSource {
  const { catalog } = settings;
  if (!catalog.filePath) {
    throw new Error(
      `Invalid configuration: ${GCP_API_ALLOWLIST_CONFIG_ROOT}.catalog.filePath is required`,
    );
  }
  if (catalog.source === 'local') {
    return createLocalCatalogSource(catalog.filePath);
  }
  if (!catalog.url) {
    throw new Error(
      `Invalid configuration: ${GCP_API_ALLOWLIST_CONFIG_ROOT}.catalog.url is required when catalog.source is git`,
    );
  }
  return createGitCatalogSource({
    gitops,
    url: catalog.url,
    branch: catalog.branch,
    filePath: catalog.filePath,
  });
}
