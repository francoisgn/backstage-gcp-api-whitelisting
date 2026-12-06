import {
  ApiException,
  LoadedCatalog,
  mergeProjectApis,
  MergedApiRow,
  PendingChange,
} from '@belayline/backstage-plugin-gcp-api-allowlist-common';
import {
  GcpCoreError,
  meetsAccessLevel,
  ScopedGcpProject,
} from '@belayline/backstage-plugin-gcp-core-common';
import type {
  GcpProjectAccessResolver,
  ServiceUsageClient,
} from '@belayline/backstage-plugin-gcp-core-node';

/** The signed-in user as gcp-core's identity resolver gives it (`email`, `userGroups`). */
export interface UserScope {
  email: string;
  userGroups: string[];
}

/** The permission a reader identity needs on a project to list its services (docs/iam-permissions.md). */
export const SERVICES_LIST_PERMISSION = 'serviceusage.services.list';

export type ProjectApis =
  | {
      status: 'ok';
      project: ScopedGcpProject;
      canToggle: boolean;
      catalogLoaded: boolean;
      rows: MergedApiRow[];
    }
  | {
      status: 'unreadable';
      project: ScopedGcpProject;
      canToggle: false;
      missingPermission: typeof SERVICES_LIST_PERMISSION;
    };

/**
 * Reads a project's live state (spec §4.2): the user's projects from gcp-core's access resolver, the enabled services
 * from gcp-core's `ServiceUsageClient` (`services.list` with `filter=state:ENABLED`, paginated by the client), merged
 * with the active catalog, the open change requests and the active exceptions.
 */
export function createProjectApiReader(options: {
  projects: GcpProjectAccessResolver;
  serviceUsage: ServiceUsageClient;
  catalog: () => LoadedCatalog | undefined;
  openChanges: (
    projectId: string,
  ) => Promise<Array<{ apisToEnable: string[]; apisToDisable: string[] }>>;
  activeExceptions: (projectId: string, now: Date) => Promise<ApiException[]>;
  ignoreServices: readonly string[];
  now?: () => Date;
}) {
  const now = options.now ?? (() => new Date());

  async function listProjects(user: UserScope): Promise<ScopedGcpProject[]> {
    const projects = await options.projects.listUserProjects(
      user.email,
      user.userGroups,
      'read',
    );
    return [...projects].sort((a, b) =>
      a.projectId < b.projectId ? -1 : Number(a.projectId > b.projectId),
    );
  }

  /** The project as the user sees it; NOT_FOUND when out of scope, so that existence does not leak. */
  async function findProject(
    user: UserScope,
    projectId: string,
  ): Promise<ScopedGcpProject> {
    const project = (await listProjects(user)).find(
      p => p.projectId === projectId,
    );
    if (!project) throw new GcpCoreError('NOT_FOUND', 'project not found');
    return project;
  }

  async function getProjectApis(
    user: UserScope,
    projectId: string,
    permissions: { mayToggle: boolean },
  ): Promise<ProjectApis> {
    const project = await findProject(user, projectId);
    const canToggle =
      permissions.mayToggle &&
      meetsAccessLevel(project.accessLevel, 'configure');

    let enabledServices: string[];
    try {
      enabledServices = await options.serviceUsage.listEnabledServices(
        projectId,
      );
    } catch (error) {
      if (error instanceof GcpCoreError && error.code === 'FORBIDDEN') {
        return {
          status: 'unreadable',
          project,
          canToggle: false,
          missingPermission: SERVICES_LIST_PERMISSION,
        };
      }
      throw error;
    }

    const at = now();
    const [open, exceptions] = await Promise.all([
      options.openChanges(projectId),
      options.activeExceptions(projectId, at),
    ]);
    const pending: PendingChange[] = open.flatMap(change => [
      ...change.apisToEnable.map(service => ({
        service,
        action: 'enable' as const,
      })),
      ...change.apisToDisable.map(service => ({
        service,
        action: 'disable' as const,
      })),
    ]);
    const catalog = options.catalog();
    return {
      status: 'ok',
      project,
      canToggle,
      catalogLoaded: catalog !== undefined,
      rows: mergeProjectApis({
        enabledServices,
        catalog,
        environment: project.environment,
        exceptions,
        pending,
        now: at,
        canToggle,
        ignoreServices: options.ignoreServices,
      }),
    };
  }

  return { listProjects, findProject, getProjectApis };
}

export type ProjectApiReader = ReturnType<typeof createProjectApiReader>;
