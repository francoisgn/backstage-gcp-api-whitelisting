import {
  isMap,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  Scalar,
  YAMLMap,
  YAMLSeq,
} from 'yaml';
import { PatchError } from './errors';
import { keyPath, nextList } from './list';

// `yaml-list` (spec §5.1, ADR 0005): rewrites the sequence at a dotted key path, surgically. The `yaml` library
// (https://eemeli.org/yaml/#documents) validates the file and gives each node's source range; only the lines of the
// sequence change, the rest of the file is kept byte for byte.
// - Block sequence: one `- item` line per item, sorted; a kept item keeps its line as written (quotes, comment after
//   it); comment lines above an item move with it, those above the first item stay first; blank lines between items
//   go. An empty result becomes `key: []`. An item written over several lines is refused.
// - Flow sequence (`[a, b]`): rewritten as `[a, b]`; refused when it holds a comment.
// - A missing path is appended to the deepest existing block mapping (two-space steps); a disable on a missing path
//   changes nothing.

type Range = [number, number, number];

/** Applies the change to the sequence at `variableName` of a YAML file. Pure. */
export function patchYamlList(
  source: string,
  variableName: string,
  apisToEnable: readonly string[],
  apisToDisable: readonly string[],
): string {
  const path = keyPath(variableName);
  const doc = parseDocument(source);
  if (doc.errors.length > 0) {
    throw new PatchError('parse-error', `invalid YAML (${doc.errors[0].code})`);
  }
  const notAList = () =>
    new PatchError('not-a-list', `${variableName} is not a list`);
  for (let i = 1; i <= path.length - 1; i++) {
    const parent = doc.getIn(path.slice(0, i), true);
    if (parent !== undefined && !isMap(parent)) throw notAList();
  }
  if (doc.contents !== null && !isMap(doc.contents)) throw notAList();

  const node = doc.getIn(path, true);
  if (node !== undefined && !isSeq(node)) throw notAList();
  if (node === undefined) {
    const list = nextList([], apisToEnable, apisToDisable);
    if (apisToEnable.length === 0) return source;
    return insertPath(source, doc, path, list);
  }

  const seq = node as YAMLSeq;
  for (const item of seq.items) {
    if (!isScalar(item) || typeof item.value !== 'string') {
      throw new PatchError(
        'unsupported-item',
        `${variableName} holds an item that is not a string`,
      );
    }
  }
  const items = seq.items as Scalar<string>[];
  const list = nextList(
    items.map(i => i.value),
    apisToEnable,
    apisToDisable,
  );
  const [start, end] = seq.range as Range;

  if (seq.flow || items.length === 0) {
    if (source.slice(start, end).includes('#')) {
      throw new PatchError(
        'unsupported-item',
        `${variableName} is a flow sequence holding a comment`,
      );
    }
    return `${source.slice(0, start)}[${list.join(', ')}]${source.slice(end)}`;
  }

  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lineStart = (pos: number) => source.lastIndexOf('\n', pos - 1) + 1;
  const lineEnd = (pos: number) => {
    const n = source.indexOf('\n', pos);
    const to = n < 0 ? source.length : n;
    return source[to - 1] === '\r' ? to - 1 : to;
  };
  const regionStart = lineStart((items[0].range as Range)[0]);
  const regionEnd = lineEnd((items[items.length - 1].range as Range)[1]);
  const lines = source.slice(regionStart, regionEnd).split(/\r?\n/);

  // Each item line, with the comment lines written above it.
  const kept = new Map<string, { line: string; before: string[] }>();
  let pending: string[] = [];
  let index = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    if (trimmed.startsWith('#')) {
      pending.push(line);
      continue;
    }
    if (!/^\s*-(\s|$)/.test(line) || index >= items.length) {
      throw new PatchError(
        'unsupported-item',
        `${variableName} holds an item written over several lines`,
      );
    }
    const value = items[index++].value;
    const known = kept.get(value);
    if (known) known.before.push(...pending);
    else kept.set(value, { line, before: pending });
    pending = [];
  }
  if (index !== items.length) {
    throw new PatchError(
      'unsupported-item',
      `${variableName} holds an item written over several lines`,
    );
  }

  if (list.length === 0) {
    const pair = findPair(doc, path);
    const keyEnd = (pair.key as Scalar).range![1];
    return `${source.slice(0, keyEnd)}: []${source.slice(regionEnd)}`;
  }
  const dash = /^\s*-\s*/.exec(lines.find(l => /^\s*-/.test(l))!)![0];
  const out: string[] = [];
  for (const value of list) {
    const item = kept.get(value);
    if (item) out.push(...item.before, item.line);
    else out.push(`${dash}${value}`);
  }
  out.push(...pending);
  return source.slice(0, regionStart) + out.join(eol) + source.slice(regionEnd);
}

function findPair(doc: ReturnType<typeof parseDocument>, path: string[]) {
  const parent = (
    path.length === 1 ? doc.contents : doc.getIn(path.slice(0, -1), true)
  ) as YAMLMap;
  const pair = parent.items.find(
    p => isPair(p) && isScalar(p.key) && p.key.value === path[path.length - 1],
  );
  if (!pair) throw new PatchError('not-a-list', 'list not found');
  return pair;
}

function insertPath(
  source: string,
  doc: ReturnType<typeof parseDocument>,
  path: string[],
  list: string[],
): string {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  let depth = 0;
  let map = (doc.contents as YAMLMap | null) ?? undefined;
  while (depth < path.length - 1) {
    const next = doc.getIn(path.slice(0, depth + 1), true);
    if (next === undefined) break;
    map = next as YAMLMap;
    depth++;
  }
  if (map?.flow) {
    throw new PatchError(
      'unsupported-item',
      'cannot add a list to a flow mapping',
    );
  }

  let indent = '';
  let at = source.length;
  if (map && map.items.length > 0) {
    const firstKey = map.items[0].key as Scalar;
    const keyStart = firstKey.range![0];
    indent = ' '.repeat(
      keyStart - (source.lastIndexOf('\n', keyStart - 1) + 1),
    );
    const valueEnd = (map.range as Range)[1];
    const n = source.indexOf('\n', valueEnd - 1);
    at = n < 0 ? source.length : n + 1;
  } else if (map && depth > 0) {
    throw new PatchError(
      'unsupported-item',
      'cannot add a list to an empty mapping',
    );
  }
  const key = (k: string) =>
    /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
  const out: string[] = [];
  for (const segment of path.slice(depth)) {
    out.push(`${indent}${key(segment)}:`);
    indent += '  ';
  }
  list.forEach(v => out.push(`${indent}- ${v}`));
  const before = at > 0 && !source.slice(0, at).endsWith('\n') ? eol : '';
  return `${source.slice(0, at)}${before}${out.join(eol)}${eol}${source.slice(
    at,
  )}`;
}
