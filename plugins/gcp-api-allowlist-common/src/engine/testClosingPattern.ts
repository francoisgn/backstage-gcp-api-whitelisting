/**
 * GitLab's default issue closing pattern, for tests: the regex documented in
 * https://docs.gitlab.com/user/project/issues/managing_issues/#default-closing-pattern (source
 * `doc/user/project/issues/managing_issues.md`, same value as `issue_closing_pattern` in `config/gitlab.yml.example`),
 * with `%{issue_ref}` replaced by every reference form GitLab documents: `#123`, `group/project#123`, the full URL
 * of an issue or a work item (project or group), and the `GL-123` and `[issue:123]` forms of
 * https://docs.gitlab.com/user/markdown/#gitlab-specific-references. GitLab scans the raw text of a description or a
 * commit message with it, Markdown context (a fenced block) ignored. The path parts are wider than GitLab's own
 * reference parser on purpose (any word character, `.`, `/`, `-`; any URL host and path before `/-/`): a test that
 * finds no match with it holds for the narrower one.
 */
const ISSUE_REF = String.raw`(?:[\w.\/-]*#\d+|https?:\/\/\S+?\/-\/(?:issues|work_items)\/\d+|GL-\d+|\[issue:(?:[\w.\/-]+\/)?\d+\])`;

export const GITLAB_DEFAULT_CLOSING_PATTERN = new RegExp(
  String.raw`\b((?:[Cc]los(?:e[sd]?|ing)|\b[Ff]ix(?:e[sd]|ing)?|\b[Rr]esolv(?:e[sd]?|ing)|\b[Ii]mplement(?:s|ed|ing)?)(:?) +(?:(?:issues? +)?${ISSUE_REF}(?:(?: *,? +and +| *,? *)?)|([A-Z][A-Z0-9_]+-\d+))+)`,
  'g',
);
