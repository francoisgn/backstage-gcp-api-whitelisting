/** Longest user text, in characters, that {@link inertMarkdown} keeps by default. @public */
export const MAX_INERT_TEXT_LENGTH = 2000;

// C0 controls but tab and line feed, DEL, C1 controls, and the bidirectional overrides and isolates (a "Trojan
// Source" line reads differently from what it is).
// eslint-disable-next-line no-control-regex -- matching control characters is the point: they are removed.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/g;
// `@name` mentions, `#12` / `org/repo#12` issue references, GitLab's `!12` merge request references: a zero-width
// space after the sigil keeps the text readable and stops the forge from linking or notifying.
const REFERENCE = /([@#!])(?=[\p{L}\p{N}_])/gu;

/**
 * User text (a change reason, a justification) made inert for a merge or pull request description: one fenced code
 * block whose fence is longer than any run of backticks in the text, so that no line can close it; every line
 * indented, so that none starts with `/` (GitLab runs quick actions written at the start of a description line:
 * https://docs.gitlab.com/user/project/quick_actions/); mentions and references broken; control characters
 * removed; the length capped. A blank text gives an empty string. Pure.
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
    .replace(REFERENCE, '$1​')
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
