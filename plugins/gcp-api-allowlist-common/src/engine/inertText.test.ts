import { inertMarkdown } from './inertText';
import { GITLAB_DEFAULT_CLOSING_PATTERN } from './testClosingPattern';

// Every reference form GitLab's default closing pattern accepts (testClosingPattern.ts), with and without a sigil.
const GITLAB_CLOSING = [
  'Closes https://gitlab.example.com/grp/iac/-/issues/12',
  'Fixes: https://gitlab.example.com/grp/iac/-/issues/12 and https://gitlab.example.com/grp/iac/-/work_items/7',
  'Resolving https://gitlab.example.com/groups/grp/-/work_items/8',
  'Closes GL-12',
  'Implementing GL-12',
  'Closes GH-12',
  'Closes [issue:12]',
  'Closes [issue:grp/iac/12]',
  'Resolves PROJ-123',
  'Closing #12',
  'fixing grp/iac#12',
  'Closes issue #12',
  'closes issues #1, #2 and #3',
];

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
  ...GITLAB_CLOSING,
  // GitHub closes from `<keyword> #n` or `owner/repo#n`; a full issue URL is broken all the same.
  'Closes https://github.example.com/org/repo/issues/12',
  // A GitHub enterprise-team mention has no word character after the @.
  'cc @/ent:platform-team',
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
      // Every @ is followed by the zero-width space that breaks a mention, whatever comes after it.
      expect(out).not.toMatch(/@(?!\u200b)/);
      expect(out).not.toMatch(/#\d/);
      expect(out).not.toMatch(/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#\d/);
      // No link and no reference number left whole, whatever the forge's closing pattern (an administrator can
      // change GitLab's): every "://" and every digit run after a letter, "-", ":", "/" or "[" is broken.
      expect(out).not.toMatch(/:\/\//);
      expect(out).not.toMatch(/[\p{L}\-:/[]\d/u);
      // GitLab reads closing patterns in the raw description, fenced or not.
      expect(out.match(GITLAB_DEFAULT_CLOSING_PATTERN)).toBeNull();
    },
  );

  it('the closing pattern of the test matches every payload as written (the test can fail)', () => {
    GITLAB_CLOSING.forEach(p =>
      expect(p.match(GITLAB_DEFAULT_CLOSING_PATTERN)).not.toBeNull(),
    );
  });

  it('keeps the words readable', () => {
    const out = inertMarkdown('Needed for the\nnightly export');

    expect(out).toContain('Needed for the');
    expect(out).toContain('nightly export');
  });

  it('removes control characters but keeps line breaks and tabs', () => {
    const out = inertMarkdown(
      'a\u0000b\u001bc\r\nd\te\u202Ef\u200Eg\u200Fh\u061Ci\uFEFFj\u2028k\u2029l',
    );

    expect(out).not.toMatch(
      // eslint-disable-next-line no-control-regex -- the assertion is that no control character is left.
      /[\u0000-\u0008\u000b-\u001f\u007f\u202e\u200e\u200f\u061c\ufeff\u2028\u2029]/,
    );
    expect(out).toContain('fghijkl');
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
