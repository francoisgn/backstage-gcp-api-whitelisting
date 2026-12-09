import { createBuiltInPatcher } from './builtIn';
import { PatchError } from './errors';

const PROJECT = 'PROJECT_A';
const ENV = 'ENV_A';

const patcher = (filePathTemplate: string) =>
  createBuiltInPatcher('tfvars-list', {
    variableName: 'activate_apis',
    filePathTemplate,
  });

describe('resolveTargetFilePath', () => {
  it('fills the project id and the environment', () => {
    expect(
      patcher(
        'projects/{environment}/{projectId}/apis.auto.tfvars',
      ).resolveTargetFilePath(PROJECT, ENV),
    ).toBe('projects/ENV_A/PROJECT_A/apis.auto.tfvars');
  });

  it.each([
    ['../escape', ENV],
    ['proj/sub', ENV],
    [PROJECT, '..'],
    [PROJECT, 'env\\dev'],
    ['', ENV],
  ])('refuses project %j and environment %j', (projectId, environment) => {
    expect(() =>
      patcher(
        'projects/{environment}/{projectId}/a.tfvars',
      ).resolveTargetFilePath(projectId, environment),
    ).toThrow(PatchError);
  });

  it('refuses a template that needs an environment when there is none', () => {
    expect(() =>
      patcher(
        'projects/{environment}/{projectId}/a.tfvars',
      ).resolveTargetFilePath(PROJECT),
    ).toThrow(expect.objectContaining({ code: 'invalid-path' }));
  });

  it('accepts a template without environment', () => {
    expect(patcher('{projectId}.tfvars').resolveTargetFilePath(PROJECT)).toBe(
      'PROJECT_A.tfvars',
    );
  });

  it('refuses an unknown built-in patcher id', () => {
    expect(() =>
      createBuiltInPatcher('xml-list' as never, {
        variableName: 'x',
        filePathTemplate: 'x',
      }),
    ).toThrow(expect.objectContaining({ code: 'unknown-patcher' }));
  });
});
