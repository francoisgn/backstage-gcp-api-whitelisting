import type { z } from 'zod';

/**
 * A problem found in an input document: a JSON pointer and a message. Never carries the offending value, so that an
 * issue can be logged without leaking data.
 *
 * @public
 */
export interface ContractIssue {
  path: string;
  message: string;
}

const pointer = (segments: PropertyKey[]) =>
  segments
    .map(s => `/${String(s).replace(/~/g, '~0').replace(/\//g, '~1')}`)
    .join('');

/**
 * Zod issues as {@link ContractIssue}s; an unknown key is reported at its own path (`/apis/0/teir`), as a JSON
 * Schema validator does.
 *
 * @public
 */
export function toContractIssues(error: z.ZodError): ContractIssue[] {
  return error.issues.flatMap(issue =>
    issue.code === 'unrecognized_keys'
      ? issue.keys.map(key => ({
          path: pointer([...issue.path, key]),
          message: 'unknown property',
        }))
      : [{ path: pointer(issue.path), message: issue.message }],
  );
}
