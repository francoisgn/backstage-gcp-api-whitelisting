/** Longest user text, in characters, that {@link inertMarkdown} keeps by default. @public */
export const MAX_INERT_TEXT_LENGTH = 2000;

// C0 controls but tab and line feed, DEL, C1 controls, the bidirectional marks, overrides and isolates (a "Trojan
// Source" line reads differently from what it is: U+061C, U+200E, U+200F, U+202A-U+202E, U+2066-U+2069), the line
// and paragraph separators U+2028 and U+2029, and the byte order mark U+FEFF.
// Built from a raw string, never as literal characters: a line separator written in a regex literal ends it.
const CONTROL = new RegExp(
  String.raw`[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]`,
  'g',
);
const ZWSP = '\u200b';
// Mentions (`@name`, and GitHub's `@/ent:team` with no word character after the @), `#12` / `org/repo#12` issue
// references, GitLab's `!12` merge request references: a zero-width space after the sigil keeps the text readable
// and stops the forge from linking or notifying.
const SIGIL = /([@#!])(?=\S)/g;
// References without a sigil, which a closing pattern also accepts and an administrator can widen (GitLab's default
// closing pattern: https://docs.gitlab.com/user/project/issues/managing_issues/#default-closing-pattern): full issue
// or work item URLs, `GL-12`, `[issue:12]`, tracker keys such as `PROJ-123`. Every `://` is broken, and a zero-width
// space goes before any digit run that follows a letter, `-`, `:`, `/` or `[`, so that no reference number is whole.
const SCHEME = /:\/\//g;
const NUMBER = /([\p{L}\-:/[])(?=\d)/gu;

/**
 * User text (a change reason, a justification) made inert for a merge or pull request description: one fenced code
 * block whose fence is longer than any run of backticks in the text, so that no line can close it; every line
 * indented, so that none starts with `/` (GitLab runs quick actions written at the start of a description line:
 * https://docs.gitlab.com/user/project/quick_actions/); mentions, references, links and reference numbers broken
 * by a zero-width space (GitLab reads closing patterns in the raw text, fence or not); control and direction
 * characters removed; the length capped. A blank text gives an empty string. Pure.
 *
 * Defence in depth: the plugin keeps user text out of the forge (the change description carries no reason); use this
 * only where user text must reach a forge.
 *
 * @public
 */
export function inertMarkdown(
  text: string,
  options: { maxLength?: number } = {},
): string {
  const maxLength = options.maxLength ?? MAX_INERT_TEXT_LENGTH;
  let clean = text.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();
  if (clean === '') return '';
  let truncated = false;
  if ([...clean].length > maxLength) {
    clean = [...clean].slice(0, maxLength).join('');
    truncated = true;
  }
  const body = clean
    .replace(SIGIL, `$1${ZWSP}`)
    .replace(SCHEME, `:${ZWSP}//`)
    .replace(NUMBER, `$1${ZWSP}`)
    .split('\n')
    .map(line => `  ${line}`);
  if (truncated) body.push('  (truncated)');
  const longestRun = Math.max(
    0,
    ...(clean.match(/`+/g) ?? []).map(run => run.length),
  );
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return [`${fence}text`, ...body, fence].join('\n');
}
