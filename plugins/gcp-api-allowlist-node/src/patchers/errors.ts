/**
 * Why a patch was refused. No file is written when a patcher throws.
 *
 * @public
 */
export type PatchErrorCode =
  | 'parse-error'
  | 'not-a-list'
  | 'unsupported-item'
  | 'conflicting-change'
  | 'invalid-service'
  | 'invalid-path'
  | 'unknown-patcher';

/** @public */
export class PatchError extends Error {
  readonly code: PatchErrorCode;

  constructor(code: PatchErrorCode, message: string) {
    super(message);
    this.name = 'PatchError';
    this.code = code;
  }
}
