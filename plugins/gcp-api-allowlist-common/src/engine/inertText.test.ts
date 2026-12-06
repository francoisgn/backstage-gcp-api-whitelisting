import { inertMarkdown } from './inertText';

// Lines a forge would act on if they reached a merge or pull request description as written.
const FORGE_PAYLOADS = [
  // GitLab quick actions run from a description line that starts with "/".
  'x\n/merge',
  '/approve',
  'ok\n/assign @someone\n/label ~urgent',
  // Mentions and references: notifications sent as the bot, issues closed on merge.
  'cc @my-group and @someone',
  'Fixes #12',
  'closes other-org/iac-repo#3',
  // Breaking out of the fence.
  '```\n/merge\n```',
  '~~~~~~\n/merge',
];

describe('inertMarkdown', () => {
  it.each(FORGE_PAYLOADS)(
    'keeps %j inside one fenced block, no line starting with "/", no live @ or # reference',
    text => {
      const out = inertMarkdown(text);
      const lines = out.split('\n');
      const fence = lines[0];

      expect(fence).toMatch(/^(`{3,}|~{3,})text$/);
      const marker = fence.replace(/text$/, '');
      expect(lines[lines.length - 1]).toBe(marker);
      const body = lines.slice(1, -1);
      // No inner line can close the fence (a closing fence is at least as long as the opening one).
      body.forEach(line =>
        expect(line.trimStart().startsWith(marker)).toBe(false),
      );
      body.forEach(line => expect(line.startsWith('/')).toBe(false));
      expect(out).not.toMatch(/@[A-Za-z0-9_-]/);
      expect(out).not.toMatch(/#\d/);
      expect(out).not.toMatch(/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#\d/);
    },
  );

  it('keeps the words readable', () => {
    const out = inertMarkdown('Needed for the\nnightly export');

    expect(out).toContain('Needed for the');
    expect(out).toContain('nightly export');
  });

  it('removes control characters but keeps line breaks and tabs', () => {
    const out = inertMarkdown('a\u0000b\u001bc\r\nd\te\u202Ef');

    // eslint-disable-next-line no-control-regex -- the assertion is that no control character is left.
    expect(out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f‮]/);
    expect(out).toContain('abc');
    expect(out).toContain('d\te');
  });

  it('caps the length and says so', () => {
    const out = inertMarkdown('a'.repeat(5000), { maxLength: 100 });

    expect(out).toContain('a'.repeat(100));
    expect(out).not.toContain('a'.repeat(101));
    expect(out).toContain('(truncated)');
  });

  it('returns an empty string for blank text', () => {
    expect(inertMarkdown('  \n ')).toBe('');
  });
});
