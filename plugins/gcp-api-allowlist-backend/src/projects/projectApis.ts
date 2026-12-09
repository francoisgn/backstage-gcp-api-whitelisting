import {
  AllowlistProject,
  classifyDrift,
  ApiException,
  ChangeRequestStatus,
  LoadedCatalog,
  mergeProjectApis,
  MergedApiRow,
  PendingChange,
  PendingStatus,
  ProjectListItem,
  ProjectSummary,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import {
  GcpCoreError,
  meetsAccessLevel,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type {
  GcpProjectAccessResolver,
  ServiceUsageClient,
} from '@gcp-backstage/backstage-plugin-gcp-core-node';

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
  openChanges: (projectId: string) => Promise<
    Array<{
      apisToEnable: string[];
      apisToDisable: string[];
      status?: ChangeRequestStatus;
    }>
  >;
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
    const pending: PendingChange[] = open.flatMap(change => {
      const status: PendingStatus =
        change.status === 'PENDING_APPROVAL' ? 'PENDING_APPROVAL' : 'MR_OPEN';
      return [
        ...change.apisToEnable.map(service => ({
          service,
          action: 'enable' as const,
          status,
        })),
        ...change.apisToDisable.map(service => ({
          service,
          action: 'disable' as const,
          status,
        })),
      ];
    });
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

  async function summarise(project: ScopedGcpProject): Promise<ProjectSummary> {
    let enabledServices: string[];
    try {
      enabledServices = await options.serviceUsage.listEnabledServices(
        project.projectId,
      );
    } catch (error) {
      return error instanceof GcpCoreError && error.code === 'FORBIDDEN'
        ? { status: 'unreadable' }
        : { status: 'error' };
    }
    const at = now();
    const [open, exceptions] = await Promise.all([
      options.openChanges(project.projectId),
      options.activeExceptions(project.projectId, at),
    ]);
    const driftCount = classifyDrift({
      enabledServices,
      catalog: options.catalog(),
      exceptions,
      now: at,
      ignoreServices: options.ignoreServices,
      environment: project.environment,
    }).length;
    return {
      status: 'ok',
      enabledCount: new Set(enabledServices.map(s => s.toLowerCase())).size,
      driftCount,
      pendingCount: open.length,
    };
  }

  /**
   * The project selector (spec §4.2 item 1): the user's projects with their environment, enabled API count, drift
   * count and open requests. Live reads are bounded: at most `maxProjects` summaries (the others are `skipped`),
   * `concurrency` at a time. A project that cannot be read does not fail the list.
   */
  async function listProjectSummaries(
    user: UserScope,
    limits: { maxProjects?: number; concurrency?: number } = {},
  ): Promise<ProjectListItem[]> {
    const maxProjects = limits.maxProjects ?? 50;
    const concurrency = Math.max(1, limits.concurrency ?? 4);
    const projects = await listProjects(user);
    const summaries: ProjectSummary[] = projects.map(() => ({
      status: 'skipped',
    }));
    let next = 0;
    const worker = async () => {
      while (next < Math.min(maxProjects, projects.length)) {
        const index = next++;
        try {
          summaries[index] = await summarise(projects[index]);
        } catch {
          summaries[index] = { status: 'error' };
        }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    return projects.map((project, index) => ({
      ...toAllowlistProject(project),
      summary: summaries[index],
    }));
  }

  /**
   * gcp-core `checkProjectAccess` with an explicit level, called by every write: FORBIDDEN unless the resolver
   * confirms the level for this user and project now.
   */
  async function requireAccess(
    user: UserScope,
    projectId: string,
    level: ProjectAccessLevel,
  ): Promise<void> {
    const ok = await options.projects.checkProjectAccess(
      user.email,
      user.userGroups,
      projectId,
      level,
    );
    if (!ok) {
      throw new GcpCoreError('FORBIDDEN', 'not allowed to change this project');
    }
  }

  return {
    listProjects,
    findProject,
    getProjectApis,
    listProjectSummaries,
    requireAccess,
  };
}

/** The project fields the REST contract exposes (labels, owners and billing stay on the server). */
export function toAllowlistProject(
  project: ScopedGcpProject,
): AllowlistProject {
  return {
    projectId: project.projectId,
    displayName: project.displayName,
    ...(project.environment ? { environment: project.environment } : {}),
    accessLevel: project.accessLevel,
  };
}

export type ProjectApiReader = ReturnType<typeof createProjectApiReader>;
