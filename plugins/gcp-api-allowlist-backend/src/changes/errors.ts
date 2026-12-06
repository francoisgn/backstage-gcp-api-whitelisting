/**
 * The request is valid but the project cannot be changed as configured (HTTP 422): for example a project without
 * environment when `gitops.filePathTemplate` needs `{environment}`. gcp-core's error codes have no 422, so the router
 * answers this one itself, with the same envelope (SUITE §5).
 */
export class UnprocessableError extends Error {
  readonly name = 'UnprocessableError';
  readonly code = 'UNPROCESSABLE';
  readonly status = 422;
  constructor(message: string, readonly details: Record<string, unknown>) {
    super(message);
  }
}
