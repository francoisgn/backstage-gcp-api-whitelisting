import { CONTRACT_SCHEMA_FILES, generateContractSchemas } from './jsonSchema';

describe('generateContractSchemas', () => {
  it('generates a draft 2020-12 schema with a versioned $id, deterministically', () => {
    const first = generateContractSchemas();
    const doc = JSON.parse(first[CONTRACT_SCHEMA_FILES.catalog]);

    expect(doc.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(doc.$id).toMatch(
      /\/schemas\/v1\/api-allowlist-catalog\.schema\.json$/,
    );
    expect(doc.title).toBe('GCP API allowlist catalog');
    expect(doc.additionalProperties).toBe(false);
    expect(doc.properties.apis.items.properties.tier.enum).toEqual([
      'allowed',
      'restricted',
      'forbidden',
      'locked',
    ]);
    expect(generateContractSchemas()).toEqual(first);
  });
});
