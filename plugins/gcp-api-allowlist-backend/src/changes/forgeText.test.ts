import {
  capLine,
  fitList,
  FORGE_BRANCH_MAX_LENGTH,
  FORGE_TITLE_MAX_LENGTH,
  ITSM_SUMMARY_MAX_LENGTH,
  MAX_BRANCH_PREFIX_LENGTH,
} from './forgeText';

const services = (n: number) =>
  Array.from({ length: n }, (_, i) => `+service-${i}.googleapis.com`);

describe('fitList', () => {
  it('lists every item when the whole text fits', () => {
    expect(fitList('head', ['+a', '-b'], 255)).toBe('head (+a, -b)');
  });

  it('gives the head alone without items', () => {
    expect(fitList('head', [], 255)).toBe('head');
  });

  it.each([100, 199, 255])(
    'never exceeds %i characters, lists the first items and counts the others',
    max => {
      const items = services(200);
      const text = fitList('API allowlist: p: +200 / -0', items, max);
      expect(text.length).toBeLessThanOrEqual(max);
      const [, list, more] = /\((.*) and (\d+) more\)$/.exec(text) ?? [];
      const names = list.split(', ');
      expect(names).toEqual(items.slice(0, names.length));
      expect(names.length + Number(more)).toBe(items.length);
    },
  );

  it.each([30, 64])(
    'gives the head alone, which holds the counts, when no name fits in %i',
    max => {
      expect(fitList('API allowlist: p: +200 / -0', services(200), max)).toBe(
        'API allowlist: p: +200 / -0',
      );
    },
  );

  it('shows as many names as fit, not fewer', () => {
    const items = services(200);
    const text = fitList('h', items, 255);
    const count = text.split(', ').length;
    const oneMore = `h (${items.slice(0, count + 1).join(', ')} and ${
      items.length - count - 1
    } more)`;
    expect(oneMore.length).toBeGreaterThan(255);
  });

  it('cuts a head longer than the limit and marks the cut', () => {
    expect(fitList('x'.repeat(300), ['+a'], 255)).toBe(`${'x'.repeat(254)}…`);
  });
});

describe('capLine', () => {
  it('keeps a short line and cuts a long one to the limit, marked', () => {
    expect(capLine('abc', 3)).toBe('abc');
    expect(capLine('abcd', 3)).toBe('ab…');
  });
});

describe('limits', () => {
  it('are those of the forges and of gcp-core', () => {
    expect(FORGE_TITLE_MAX_LENGTH).toBe(255);
    expect(FORGE_BRANCH_MAX_LENGTH).toBe(200);
    // gcp-core keeps 250 characters of `[gcp-api-allowlist] <project id, at most 30>: <summary>`.
    expect(ITSM_SUMMARY_MAX_LENGTH).toBe(
      250 - '[gcp-api-allowlist] '.length - 32,
    );
    // `<prefix>/<project id, at most 30>/<12 hex>-<attempt>` stays under the branch limit up to attempt 10^50.
    expect(
      MAX_BRANCH_PREFIX_LENGTH + 1 + 30 + 1 + 12 + 1 + 50,
    ).toBeLessThanOrEqual(FORGE_BRANCH_MAX_LENGTH);
  });
});
