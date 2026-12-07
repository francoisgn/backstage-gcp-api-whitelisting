import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSimulatedGitOpsProvider } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import {
  createGitCatalogSource,
  createLocalCatalogSource,
  repositoryFromUrl,
} from './sources';

describe('catalog sources', () => {
  it('reads a local file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allowlist-'));
    const file = path.join(dir, 'allowlist.yaml');
    fs.writeFileSync(file, 'apis: []\n');

    await expect(createLocalCatalogSource(file).read()).resolves.toEqual({
      text: 'apis: []\n',
    });
    fs.rmSync(dir, { recursive: true });
  });

  it('reads a file of the catalog repository and its commit through the gcp-core GitOps provider', async () => {
    const gitops = createSimulatedGitOpsProvider({
      files: {
        'platform/gcp-api-catalog': { 'apis/allowlist.yaml': 'apis: []\n' },
      },
    });
    const source = createGitCatalogSource({
      gitops,
      url: 'https://git.example.com/platform/gcp-api-catalog.git',
      branch: 'main',
      filePath: 'apis/allowlist.yaml',
    });

    const version = await gitops.readFileVersion(
      'platform/gcp-api-catalog',
      'apis/allowlist.yaml',
    );
    await expect(source.read()).resolves.toEqual({
      text: 'apis: []\n',
      commitSha: version?.commitSha,
    });
    expect(version?.commitSha).toMatch(/^[0-9a-f]{40}$/);
  });

  it('fails when the file is absent', async () => {
    const gitops = createSimulatedGitOpsProvider({ files: {} });
    const source = createGitCatalogSource({
      gitops,
      url: 'https://git.example.com/platform/gcp-api-catalog.git',
      branch: 'main',
      filePath: 'apis/allowlist.yaml',
    });

    await expect(source.read()).rejects.toThrow('not found');
  });

  it.each([
    [
      'https://git.example.com/platform/gcp-api-catalog.git',
      'platform/gcp-api-catalog',
    ],
    ['https://git.example.com/group/sub/repo', 'group/sub/repo'],
  ])('derives the repository of %s', (url, repository) => {
    expect(repositoryFromUrl(url)).toBe(repository);
  });
});
