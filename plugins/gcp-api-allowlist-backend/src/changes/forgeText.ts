import { GCP_API_ALLOWLIST_PLUGIN_ID } from '@belayline/backstage-plugin-gcp-api-allowlist-common';

/**
 * Length limits of the texts this plugin sends to a provider, and the one helper that keeps a text under them. A
 * text over a provider's limit is refused after the branch was pushed: a FAILED request and an orphan branch.
 */

/**
 * Merge or pull request title. GitLab: `TITLE_LENGTH_MAX = 255`, `validates :title, ... length: { maximum:
 * TITLE_LENGTH_MAX }` (gitlab-org/gitlab, `app/models/concerns/issuable.rb:35,83` at commit b7333595e8f1). GitHub's
 * limit could not be read from its documentation when this was written: the same cap is kept for both.
 */
export const FORGE_TITLE_MAX_LENGTH = 255;

/** Branch name: gcp-core's `branchName` accepts `[A-Za-z0-9._/-]{1,200}` (gcp-core-node `gitops/real.ts`). */
export const FORGE_BRANCH_MAX_LENGTH = 200;

/**
 * Longest `gitops.branchPrefix`: the branch is `<prefix>/<project id>/<12 hex>[-<attempt>]`, and a project id has at
 * most 30 characters (the route's pattern), so the branch stays under {@link FORGE_BRANCH_MAX_LENGTH}.
 */
export const MAX_BRANCH_PREFIX_LENGTH = 100;

/**
 * ITSM summary: gcp-core keeps the first 250 characters of `[<plugin>] <project id>: <summary>` (gcp-core-node
 * `itsm/real.ts`, commit 883d292 pinned here), so the summary gets what is left after the plugin id and a 30-character
 * project id.
 */
export const ITSM_SUMMARY_MAX_LENGTH =
  250 - `[${GCP_API_ALLOWLIST_PLUGIN_ID}] `.length - 32;

/** `text` if it fits in `max` characters, else its start and an ellipsis, `max` characters in all. */
export function capLine(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * `<head> (<item>, <item>)` in at most `max` characters: every item when they fit, else the first ones and
 * "and n more", else the head alone (it carries the counts), else the head cut by {@link capLine}. The full list goes
 * where there is room (the merge request description, the ITSM details).
 */
export function fitList(
  head: string,
  items: readonly string[],
  max: number,
): string {
  const all = items.length > 0 ? `${head} (${items.join(', ')})` : head;
  if (all.length <= max) return all;
  for (let shown = items.length - 1; shown > 0; shown--) {
    const text = `${head} (${items.slice(0, shown).join(', ')} and ${
      items.length - shown
    } more)`;
    if (text.length <= max) return text;
  }
  return capLine(head, max);
}
