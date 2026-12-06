import { PatchError } from './errors';
import { keyPath, nextList } from './list';

// `json-list` (spec §5.1, ADR 0005; path syntax: docs/DECISIONS.md › Proposed › `patcher.json-path`): rewrites the
// array at a dotted key path of a JSON file, surgically: only the array's text changes (written one item per line,
// indented like the file), everything else is kept byte for byte (formatting, big integers, key order). A missing
// path is inserted into the deepest existing object; a disable on a missing path changes nothing.

type Node =
  | {
      kind: 'object';
      start: number;
      end: number;
      members: Array<{ key: string; keyStart: number; value: Node }>;
    }
  | { kind: 'array'; start: number; end: number; items: Node[] }
  | { kind: 'string'; start: number; end: number; value: string }
  | { kind: 'other'; start: number; end: number };

/** A span parser for JSON already validated by `JSON.parse`: records where each value starts and ends. */
function scan(source: string): Node {
  let i = 0;
  const ws = () => {
    while (i < source.length && ' \t\r\n'.includes(source[i])) i++;
  };
  const string = (): { start: number; end: number; value: string } => {
    const start = i++;
    while (source[i] !== '"') i += source[i] === '\\' ? 2 : 1;
    i++;
    return { start, end: i, value: JSON.parse(source.slice(start, i)) };
  };
  const value = (): Node => {
    ws();
    const start = i;
    const c = source[i];
    if (c === '{') {
      i++;
      const members: Array<{ key: string; keyStart: number; value: Node }> = [];
      ws();
      while (source[i] !== '}') {
        const key = string();
        ws();
        i++; // ':'
        members.push({ key: key.value, keyStart: key.start, value: value() });
        ws();
        if (source[i] === ',') i++;
        ws();
      }
      i++;
      return { kind: 'object', start, end: i, members };
    }
    if (c === '[') {
      i++;
      const items: Node[] = [];
      ws();
      while (source[i] !== ']') {
        items.push(value());
        ws();
        if (source[i] === ',') i++;
        ws();
      }
      i++;
      return { kind: 'array', start, end: i, items };
    }
    if (c === '"') return { kind: 'string', ...string() };
    while (i < source.length && !' \t\r\n,]}'.includes(source[i])) i++;
    return { kind: 'other', start, end: i };
  };
  return value();
}

/** Applies the change to the array at `variableName` of a JSON file. Pure. */
export function patchJsonList(
  source: string,
  variableName: string,
  apisToEnable: readonly string[],
  apisToDisable: readonly string[],
): string {
  const path = keyPath(variableName);
  try {
    JSON.parse(source);
  } catch {
    throw new PatchError('parse-error', 'invalid JSON');
  }
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const unit = /\n([ \t]+)\S/.exec(source)?.[1] ?? '  ';
  const indentAt = (pos: number) =>
    /^[ \t]*/.exec(source.slice(source.lastIndexOf('\n', pos - 1) + 1))![0];
  const sameLine = (a: number, b: number) => !source.slice(a, b).includes('\n');
  const notAList = () =>
    new PatchError('not-a-list', `${variableName} is not a list`);
  const array = (list: string[], indent: string) =>
    list.length === 0
      ? '[]'
      : `[${eol}${list
          .map(v => `${indent}${unit}${JSON.stringify(v)}`)
          .join(`,${eol}`)}${eol}${indent}]`;

  const root = scan(source);
  if (root.kind !== 'object') throw notAList();
  let parent = root;
  for (let depth = 0; depth < path.length; depth++) {
    const key = path[depth];
    const member = [...parent.members].reverse().find(m => m.key === key);
    const last = depth === path.length - 1;
    if (!member) {
      const list = nextList([], apisToEnable, apisToDisable);
      if (apisToEnable.length === 0) return source;
      return insert(parent, path.slice(depth), list);
    }
    if (last) {
      const node = member.value;
      if (node.kind !== 'array') throw notAList();
      if (node.items.some(item => item.kind !== 'string')) {
        throw new PatchError(
          'unsupported-item',
          `${variableName} holds an item that is not a string`,
        );
      }
      const current = node.items.map(item => (item as { value: string }).value);
      const list = nextList(current, apisToEnable, apisToDisable);
      return (
        source.slice(0, node.start) +
        array(list, indentAt(node.start)) +
        source.slice(node.end)
      );
    }
    if (member.value.kind !== 'object') throw notAList();
    parent = member.value;
  }
  throw notAList();

  function nested(keys: string[], list: string[], indent: string): string {
    const [key, ...rest] = keys;
    if (rest.length === 0) {
      return `${JSON.stringify(key)}: ${array(list, indent)}`;
    }
    return `${JSON.stringify(key)}: {${eol}${indent}${unit}${nested(
      rest,
      list,
      indent + unit,
    )}${eol}${indent}}`;
  }

  function insert(
    object: Extract<Node, { kind: 'object' }>,
    keys: string[],
    list: string[],
  ): string {
    const base = indentAt(object.start);
    if (object.members.length === 0) {
      const text = `{${eol}${base}${unit}${nested(
        keys,
        list,
        base + unit,
      )}${eol}${base}}`;
      return source.slice(0, object.start) + text + source.slice(object.end);
    }
    const first = object.members[0];
    const lastValue = object.members[object.members.length - 1].value;
    const text = sameLine(object.start, first.keyStart)
      ? `, ${JSON.stringify(
          keys.reduceRight<unknown>((v, k) => ({ [k]: v }), list),
        ).slice(1, -1)}`
      : `,${eol}${indentAt(first.keyStart)}${nested(
          keys,
          list,
          indentAt(first.keyStart),
        )}`;
    return source.slice(0, lastValue.end) + text + source.slice(lastValue.end);
  }
}
