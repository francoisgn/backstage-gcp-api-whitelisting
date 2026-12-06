import { isMap, isScalar, isSeq, parseDocument, Scalar, YAMLSeq } from 'yaml';
import { PatchError } from './errors';
import { keyPath, nextList } from './list';

// `yaml-list` (spec §5.1, ADR 0005): rewrites the sequence at a dotted key path through the `yaml` document model
// (https://eemeli.org/yaml/#documents), which keeps comments: the comments of a kept item stay with it, those of a
// removed item go. The rest of the document is re-serialised by the library (same keys, values and comments; its
// default style). A missing path is created.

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
  for (let i = 1; i <= path.length - 1; i++) {
    const parent = doc.getIn(path.slice(0, i), true);
    if (parent !== undefined && !isMap(parent)) {
      throw new PatchError('not-a-list', `${variableName} is not a list`);
    }
  }
  if (doc.contents !== null && !isMap(doc.contents)) {
    throw new PatchError('not-a-list', `${variableName} is not a list`);
  }

  const node = doc.getIn(path, true);
  if (node !== undefined && !isSeq(node)) {
    throw new PatchError('not-a-list', `${variableName} is not a list`);
  }
  const seq = (node as YAMLSeq | undefined) ?? new YAMLSeq();
  const current = new Map<string, Scalar>();
  for (const item of seq.items) {
    if (!isScalar(item) || typeof item.value !== 'string') {
      throw new PatchError(
        'unsupported-item',
        `${variableName} holds an item that is not a string`,
      );
    }
    if (!current.has(item.value)) current.set(item.value, item);
  }
  const list = nextList([...current.keys()], apisToEnable, apisToDisable);
  seq.items = list.map(value => current.get(value) ?? new Scalar(value));
  if (node === undefined) {
    doc.setIn(path, seq);
  }
  return doc.toString();
}
