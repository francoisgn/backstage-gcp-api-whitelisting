import { replaceFileMutation } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import {
  capLine,
  fitList,
  FORGE_BRANCH_MAX_LENGTH,
  FORGE_DESCRIPTION_MAX_LENGTH,
  FORGE_TITLE_MAX_LENGTH,
  inertBlockLengthBound,
  inertLengthBound,
  ITSM_SUMMARY_MAX_LENGTH,
  MAX_BRANCH_PREFIX_LENGTH,
} from './forgeText';
import {
  gitlabRecorder,
  postedDescriptionBlock,
} from './gitlabRecorder.testUtils';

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

describe('fitList with a measure', () => {
  it('keeps the measured length under the limit', () => {
    const items = services(200);
    const text = fitList('h', items, 255, inertLengthBound);
    expect(inertLengthBound(text)).toBeLessThanOrEqual(255);
    expect(text).toMatch(/ and \d+ more\)$/);
    expect(text.length).toBeLessThan(fitList('h', items, 255).length);
  });
});

describe('inertLengthBound', () => {
  /** A deterministic mix of plain text and every form gcp-core neutralises. */
  const pieces = [
    'a',
    'Z',
    '7',
    '-',
    ':',
    '/',
    '.',
    ' ',
    '\n',
    '@',
    '#',
    '!',
    '&',
    '$',
    '%',
    '[',
    '~',
    '{',
    '|',
    ']',
    '`',
    '``',
    '```',
    'fixes',
    'Closes',
    'resolved',
    'draft:',
    'fixup!',
    'squash!',
    'skip-checks',
    '[skip ci]',
    'https://x.test',
    'Key: value',
    '/merge',
    'PROJ-123',
    '\uFB03',
    '\u00BD',
    '\u212A',
    '\u202E',
    '\r\n',
    'ſ',
  ];
  const samples = Array.from({ length: 150 }, (_, n) => {
    let seed = n + 1;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    return Array.from(
      { length: 5 + (next() % 80) },
      () => pieces[next() % pieces.length],
    ).join('');
  });

  it('is never shorter than the block gcp-core posts for the same description', async () => {
    for (const description of samples) {
      const { provider, posted } = gitlabRecorder();
      await provider.openChangeRequest({
        repository: 'infra/iac',
        branch: 'probe',
        title: 'probe',
        description,
        actorEmail: 'dev@example.com',
        mutations: [replaceFileMutation('f.txt', 'x')],
      });
      const block = postedDescriptionBlock(posted.mergeRequest!.description);
      expect(block).not.toContain('(truncated)');
      expect(inertBlockLengthBound(description)).toBeGreaterThanOrEqual(
        block.length,
      );
    }
  });

  it('is never shorter than the title gcp-core posts', async () => {
    for (const sample of samples) {
      const title = sample.replace(/\s+/g, ' ').slice(0, 120);
      const { provider, posted } = gitlabRecorder();
      await provider.openChangeRequest({
        repository: 'infra/iac',
        branch: 'probe',
        title,
        description: 'd',
        actorEmail: 'dev@example.com',
        mutations: [replaceFileMutation('f.txt', 'x')],
      });
      expect(inertLengthBound(title)).toBeGreaterThanOrEqual(
        posted.mergeRequest!.title.length,
      );
    }
  });

  /**
   * gcp-core cuts the input to the cap before NFKC and its rules (helpers/inertText.ts `head`), and turns a lone `\r`
   * and U+2028/U+2029 into line breaks, where a line shaped `token: …` or `/…` gets a zero-width space.
   */
  const hostile = [
    'e\u0301'.repeat(200),
    `feat: ${'e\u0301'.repeat(130)}`,
    'Co-authored-by: a@example.com',
    'x\r/merge\rKey: v\u2028/close\u2029feat: y\r'.repeat(6),
    '\r'.repeat(40),
    '\r/'.repeat(60),
    '\u2028/'.repeat(60),
    '\u2029/'.repeat(60),
  ];

  it('fits hostile titles only when gcp-core does not cut them', async () => {
    for (const title of hostile.map(text => text.slice(0, 600))) {
      const { provider, posted } = gitlabRecorder();
      await provider.openChangeRequest({
        repository: 'infra/iac',
        branch: 'probe',
        title,
        description: 'd',
        actorEmail: 'dev@example.com',
        mutations: [replaceFileMutation('f.txt', 'x')],
      });
      const sent = posted.mergeRequest!.title;
      const fits = inertLengthBound(title) <= FORGE_TITLE_MAX_LENGTH;
      // A title whose bound fits is never cut by gcp-core.
      expect({ title, cut: fits && sent.endsWith('…') }).toEqual({
        title,
        cut: false,
      });
      expect(inertLengthBound(title)).toBeGreaterThanOrEqual(sent.length);
    }
  });

  it('fits hostile descriptions only when gcp-core does not cut them', async () => {
    for (const piece of hostile) {
      for (const description of [piece, piece.repeat(40)]) {
        const { provider, posted } = gitlabRecorder();
        await provider.openChangeRequest({
          repository: 'infra/iac',
          branch: 'probe',
          title: 'probe',
          description,
          actorEmail: 'dev@example.com',
          mutations: [replaceFileMutation('f.txt', 'x')],
        });
        const block = postedDescriptionBlock(posted.mergeRequest!.description);
        const bound = inertBlockLengthBound(description);
        const fits = bound <= FORGE_DESCRIPTION_MAX_LENGTH;
        // A description whose bound fits is never cut by gcp-core.
        expect({
          description,
          cut: fits && block.includes('(truncated)'),
        }).toEqual({ description, cut: false });
        expect(bound).toBeGreaterThanOrEqual(block.length);
      }
    }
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
    expect(FORGE_DESCRIPTION_MAX_LENGTH).toBe(8000);
    // gcp-core keeps 250 characters of `[gcp-api-allowlist] <project id, at most 30, plus a zero-width space>: <summary>`.
    expect(ITSM_SUMMARY_MAX_LENGTH).toBe(
      250 - '[gcp-api-allowlist] '.length - 33,
    );
    // `<prefix>/<project id, at most 30>/<12 hex>-<attempt>` stays under the branch limit up to attempt 10^50.
    expect(
      MAX_BRANCH_PREFIX_LENGTH + 1 + 30 + 1 + 12 + 1 + 50,
    ).toBeLessThanOrEqual(FORGE_BRANCH_MAX_LENGTH);
  });
});
