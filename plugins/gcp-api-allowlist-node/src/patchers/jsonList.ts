import { PatchError } from './errors';
import { keyPath, nextList } from './list';

// `json-list` (spec §5.1, ADR 0005; path syntax: docs/DECISIONS.md › Proposed › `patcher.json-path`): rewrites the
// array at a dotted key path of a JSON file. The file is re-serialised with two-space indentation and a final
// newline (JSON has no comments to keep). A missing path is created.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
const isObject = (v: Json | undefined): v is { [key: string]: Json } =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Applies the change to the array at `variableName` of a JSON file. Pure. */
export function patchJsonList(
  source: string,
  variableName: string,
  apisToEnable: readonly string[],
  apisToDisable: readonly string[],
): string {
  const path = keyPath(variableName);
  let root: Json;
  try {
    root = JSON.parse(source);
  } catch {
    throw new PatchError('parse-error', 'invalid JSON');
  }
  if (!isObject(root)) {
    throw new PatchError('not-a-list', `${variableName} is not a list`);
  }
  let parent = root;
  for (const key of path.slice(0, -1)) {
    const next = Object.prototype.hasOwnProperty.call(parent, key)
      ? parent[key]
      : undefined;
    if (next === undefined) {
      parent[key] = {};
    } else if (!isObject(next)) {
      throw new PatchError('not-a-list', `${variableName} is not a list`);
    }
    parent = parent[key] as { [key: string]: Json };
  }
  const last = path[path.length - 1];
  const current = Object.prototype.hasOwnProperty.call(parent, last)
    ? parent[last]
    : [];
  if (!Array.isArray(current)) {
    throw new PatchError('not-a-list', `${variableName} is not a list`);
  }
  if (current.some(v => typeof v !== 'string')) {
    throw new PatchError(
      'unsupported-item',
      `${variableName} holds an item that is not a string`,
    );
  }
  parent[last] = nextList(current as string[], apisToEnable, apisToDisable);
  return `${JSON.stringify(root, null, 2)}\n`;
}
