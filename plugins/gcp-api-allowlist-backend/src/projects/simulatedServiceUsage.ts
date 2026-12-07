import type { LoadedCatalog } from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import {
  createSimulatedServiceUsageClient,
  ServiceUsageClient,
} from '@gcp-backstage/backstage-plugin-gcp-core-node';
import { createHash } from 'node:crypto';

// An enabled service that no example catalog lists, so that the simulator shows an uncataloged row.
const UNCATALOGED = 'logging.googleapis.com';

/**
 * `gcpApiAllowlist.simulated`: a deterministic fixture per project id, built from the active catalog (every `locked`
 * service, about half of the others chosen by a hash of project id and service, and one uncataloged service), on
 * top of gcp-core's simulated Service Usage twin. No network.
 */
export function createSimulatedCatalogServiceUsage(
  catalog: () => LoadedCatalog | undefined,
): ServiceUsageClient {
  const twin = createSimulatedServiceUsageClient();
  const seed = (projectId: string) => {
    if (twin.state.has(projectId)) return;
    const services = new Set<string>([UNCATALOGED]);
    for (const entry of catalog()?.entries ?? []) {
      const byte = createHash('sha256')
        .update(`${projectId}/${entry.service}`)
        .digest()[0];
      if (entry.tier === 'locked' || byte < 128) services.add(entry.service);
    }
    twin.state.set(projectId, services);
  };
  return {
    listEnabledServices: async projectId => {
      seed(projectId);
      return twin.listEnabledServices(projectId);
    },
    getServiceState: async (projectId, service) => {
      seed(projectId);
      return twin.getServiceState(projectId, service);
    },
    enableService: async (projectId, service) => {
      seed(projectId);
      return twin.enableService(projectId, service);
    },
    disableService: async (projectId, service, options) => {
      seed(projectId);
      return twin.disableService(projectId, service, options);
    },
  };
}
