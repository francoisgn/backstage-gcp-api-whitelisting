import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { catalogSchema } from './catalog';
import { toContractIssues } from './issues';
import { CONTRACT_SCHEMA_FILES } from './jsonSchema';

// Every committed example is judged twice, by the Zod contract and by an independent JSON Schema validator (Ajv)
// loaded with the COMMITTED schema file, and the verdicts must agree (ADR 0004). The committed file, not the
// generator, is what adopters read. Each invalid example names, on its first line (`# expect: <json-pointer>`), the
// path both validators must report.
const ROOT = path.resolve(__dirname, '../../../..');
const EXAMPLES = path.join(ROOT, 'schemas', 'examples');
const schemaFile = path.join(ROOT, 'schemas', CONTRACT_SCHEMA_FILES.catalog);

const ajv = addFormats(new Ajv2020({ strict: true, allErrors: true }));
const validate = ajv.compile(JSON.parse(fs.readFileSync(schemaFile, 'utf8')));

const list = (dir: string) =>
  fs
    .readdirSync(path.join(EXAMPLES, dir))
    .filter(f => f.endsWith('.yaml'))
    .sort();
const read = (dir: string, file: string) =>
  fs.readFileSync(path.join(EXAMPLES, dir, file), 'utf8');

// The path Ajv names: for `required` and `additionalProperties`, the property itself, as Zod reports it.
function ajvPath(e: { keyword: string; instancePath: string; params: object }) {
  const params = e.params as {
    missingProperty?: string;
    additionalProperty?: string;
  };
  if (e.keyword === 'required') {
    return `${e.instancePath}/${params.missingProperty}`;
  }
  if (e.keyword === 'additionalProperties') {
    return `${e.instancePath}/${params.additionalProperty}`;
  }
  return e.instancePath;
}

describe('catalog examples', () => {
  it('has examples in both folders', () => {
    expect(list('valid').length).toBeGreaterThanOrEqual(3);
    expect(list('invalid').length).toBeGreaterThanOrEqual(10);
  });

  it.each(list('valid'))('accepts valid/%s with Zod and Ajv', file => {
    const doc = parse(read('valid', file));
    expect(catalogSchema.safeParse(doc).error?.issues).toBeUndefined();
    expect(validate(doc) ? [] : validate.errors).toEqual([]);
  });

  it.each(list('invalid'))(
    'rejects invalid/%s at the expected path with Zod and Ajv',
    file => {
      const text = read('invalid', file);
      const expected = /^# expect: (\S+)/.exec(text)?.[1];
      expect(expected).toBeDefined();
      const doc = parse(text);

      const zod = catalogSchema.safeParse(doc);
      expect(zod.success).toBe(false);
      expect(toContractIssues(zod.error!).map(i => i.path)).toContain(expected);

      expect(validate(doc)).toBe(false);
      const ajvPaths = (validate.errors ?? []).map(ajvPath);
      expect(ajvPaths).toContain(expected);
    },
  );
});
