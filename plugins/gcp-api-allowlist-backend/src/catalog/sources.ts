import type { GcpGitOpsProvider } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import fs from 'node:fs/promises';

/** Where the catalog text comes from (`gcpApiAllowlist.catalog.source`). */
export interface CatalogSource {
  /** Where it reads from, for logs: never a credential. */
  describe(): string;
  read(): Promise<{ text: string; commitSha?: string }>;
}

/** `local`: a file on the backend's disk. */
export function createLocalCatalogSource(filePath: string): CatalogSource {
  return {
    describe: () => `local file ${filePath}`,
    read: async () => ({ text: await fs.readFile(filePath, 'utf8') }),
  };
}

/**
 * `group/project` (GitLab) or `owner/repo` (GitHub) from an HTTPS repository URL, as the gcp-core GitOps provider
 * expects it.
 */
export function repositoryFromUrl(url: string): string {
  return new URL(url).pathname.replace(/^\/+/, '').replace(/\.git$/, '');
}

/**
 * `git`: the catalog file of the catalog repository, read through the gcp-core GitOps provider (its credentials,
 * its host) with `readFileVersion`: the version recorded is the SHA of the last commit that changed the file.
 */
export function createGitCatalogSource(options: {
  gitops: GcpGitOpsProvider;
  url: string;
  branch: string;
  filePath: string;
}): CatalogSource {
  const repository = repositoryFromUrl(options.url);
  return {
    describe: () =>
      `${repository} branch ${options.branch}, file ${options.filePath} (${options.gitops.id})`,
    async read() {
      const version = await options.gitops.readFileVersion(
        repository,
        options.filePath,
        options.branch,
      );
      if (version === undefined) {
        throw new Error(`catalog file not found: ${options.filePath}`);
      }
      return { text: version.content, commitSha: version.commitSha };
    },
  };
}
