import { isServiceName } from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import { PatchError } from './errors';

/**
 * The new content of the list: (current ∪ enable) \ disable, de-duplicated and sorted by code unit (the same order on
 * every machine). Every service to add must be a valid service name, so that nothing but a quoted service name is
 * ever written into an IaC file.
 */
export function nextList(
  current: readonly string[],
  apisToEnable: readonly string[],
  apisToDisable: readonly string[],
): string[] {
  for (const service of [...apisToEnable, ...apisToDisable]) {
    if (!isServiceName(service)) {
      throw new PatchError(
        'invalid-service',
        'a service to change is not a valid service name',
      );
    }
  }
  const disable = new Set(apisToDisable);
  if (apisToEnable.some(s => disable.has(s))) {
    throw new PatchError(
      'conflicting-change',
      'a service is both enabled and disabled in one change',
    );
  }
  const next = new Set([...current, ...apisToEnable]);
  disable.forEach(s => next.delete(s));
  return [...next].sort((a, b) => {
    if (a === b) return 0;
    return a < b ? -1 : 1;
  });
}

/** Splits a dotted key path (`gcp.enabled_apis`); empty segments are refused. */
export function keyPath(variableName: string): string[] {
  const segments = variableName.split('.');
  if (segments.some(s => s.length === 0)) {
    throw new PatchError('invalid-path', 'the key path has an empty segment');
  }
  return segments;
}
