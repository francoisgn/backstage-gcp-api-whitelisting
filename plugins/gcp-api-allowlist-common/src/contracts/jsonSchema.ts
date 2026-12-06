import { z } from 'zod';
import { catalogSchema } from './catalog';

/**
 * File names of the committed JSON Schemas, in the `schemas/` folder of the repository.
 *
 * @public
 */
export const CONTRACT_SCHEMA_FILES = {
  catalog: 'api-allowlist-catalog.schema.json',
} as const;

// `$id` holds the major version only. The URL is an identifier of this project, a product constant (ADR 0004);
// hosting the files there is optional. It names the current repository; the rename is tracked by an issue.
const ID_BASE =
  'https://francoisgn.github.io/backstage-gcp-api-whitelisting/schemas/v1/';

function generate(schema: z.ZodType, file: string): string {
  // `unrepresentable` stays at its default, 'throw': a Zod construct that JSON Schema cannot express fails the
  // generation, it is never replaced by `{}`.
  const generated = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io: 'input',
  }) as Record<string, unknown>;
  const { $schema, title, description, ...rest } = generated;
  return `${JSON.stringify(
    { $schema, $id: `${ID_BASE}${file}`, title, description, ...rest },
    null,
    2,
  )}\n`;
}

/**
 * The public JSON Schemas (draft 2020-12), generated from the Zod contracts: file name to file content. Pure and
 * deterministic; `yarn schemas:generate` writes them to `schemas/`, `yarn schemas:check` fails when they differ.
 *
 * @public
 */
export function generateContractSchemas(): Record<string, string> {
  return {
    [CONTRACT_SCHEMA_FILES.catalog]: generate(
      catalogSchema,
      CONTRACT_SCHEMA_FILES.catalog,
    ),
  };
}
