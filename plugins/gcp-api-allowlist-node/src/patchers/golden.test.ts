import fs from 'node:fs';
import path from 'node:path';
import { createBuiltInPatcher } from './builtIn';
import { PatchError } from './errors';

// Golden files (ADR 0005): __fixtures__/<patcher>/<case>/ holds `input.<ext>`, `change.json` (apisToEnable,
// apisToDisable) and either `expected.<ext>` (the output, byte for byte) or `error.txt` (the PatchError code).
// `UPDATE_GOLDEN=1` writes a missing `expected.<ext>` from the current output, to be reviewed before commit.
const FIXTURES = path.join(__dirname, '__fixtures__');
const OPTIONS = {
  'tfvars-list': { variableName: 'activate_apis', ext: 'tfvars' },
  'yaml-list': { variableName: 'gcp.enabled_apis', ext: 'yaml' },
  'json-list': { variableName: 'gcp.enabled_apis', ext: 'json' },
} as const;
type PatcherId = keyof typeof OPTIONS;

const cases = (Object.keys(OPTIONS) as PatcherId[]).flatMap(id =>
  fs
    .readdirSync(path.join(FIXTURES, id))
    .sort()
    .map(name => [id, name] as const),
);

function run(id: PatcherId, dir: string, currentFileContent: string) {
  const change = JSON.parse(
    fs.readFileSync(path.join(dir, 'change.json'), 'utf8'),
  );
  const patcher = createBuiltInPatcher(id, {
    variableName: OPTIONS[id].variableName,
    filePathTemplate: `projects/{environment}/{projectId}/apis.${OPTIONS[id].ext}`,
  });
  return patcher.applyPatch({
    projectId: 'PROJECT_A',
    environment: 'ENV_A',
    currentFileContent,
    apisToEnable: change.apisToEnable,
    apisToDisable: change.apisToDisable,
    actorEmail: 'user@example.com',
  });
}

describe('built-in patchers, golden files', () => {
  it('has cases for every patcher', () => {
    for (const id of Object.keys(OPTIONS)) {
      expect(cases.filter(([p]) => p === id).length).toBeGreaterThanOrEqual(3);
    }
  });

  const hasError = (id: PatcherId, name: string) =>
    fs.existsSync(path.join(FIXTURES, id, name, 'error.txt'));
  const read = (id: PatcherId, name: string, file: string) =>
    fs.readFileSync(path.join(FIXTURES, id, name, file), 'utf8');

  it.each(cases.filter(([id, name]) => hasError(id, name)))(
    '%s / %s is refused with the expected code',
    (id, name) => {
      const dir = path.join(FIXTURES, id, name);
      const input = read(id, name, `input.${OPTIONS[id].ext}`);
      const code = read(id, name, 'error.txt').trim();

      expect(() => run(id, dir, input)).toThrow(PatchError);
      expect(() => run(id, dir, input)).toThrow(
        expect.objectContaining({ code }),
      );
    },
  );

  it.each(cases.filter(([id, name]) => !hasError(id, name)))(
    '%s / %s gives the expected file, idempotently',
    (id, name) => {
      const dir = path.join(FIXTURES, id, name);
      const { ext } = OPTIONS[id];
      const expectedFile = path.join(dir, `expected.${ext}`);
      const output = run(id, dir, read(id, name, `input.${ext}`));
      if (!fs.existsSync(expectedFile) && process.env.UPDATE_GOLDEN === '1') {
        fs.writeFileSync(expectedFile, output);
      }

      expect(output).toBe(fs.readFileSync(expectedFile, 'utf8'));
      // Idempotent: the same change applied to the result changes nothing.
      expect(run(id, dir, output)).toBe(output);
    },
  );
});
