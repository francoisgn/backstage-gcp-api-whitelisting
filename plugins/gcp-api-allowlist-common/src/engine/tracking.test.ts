import { trackChangeRequest } from './tracking';

describe('trackChangeRequest', () => {
  it.each([
    ['PENDING_APPROVAL', false, 'PENDING_APPROVAL'],
    ['APPLIED', false, 'APPLIED'],
    ['FAILED', false, 'FAILED'],
    ['REJECTED', false, 'REJECTED'],
    ['REJECTED', true, 'DRY_RUN'],
  ] as const)(
    'shows a %s request (shadow %s) as %s without asking the provider',
    (status, shadow, display) => {
      expect(trackChangeRequest({ status, shadow })).toEqual({ display });
    },
  );

  it('keeps MR_OPEN when the request has no merge request reference to ask about', () => {
    expect(trackChangeRequest({ status: 'MR_OPEN', shadow: false })).toEqual({
      display: 'MR_OPEN',
    });
  });

  it('shows UNKNOWN, never FAILED, when the provider cannot be read', () => {
    expect(
      trackChangeRequest({
        status: 'MR_OPEN',
        shadow: false,
        live: 'unavailable',
      }),
    ).toEqual({ display: 'UNKNOWN' });
  });

  it.each([
    // change request state, pipeline state, display, status to persist
    ['open', 'pending', 'PIPELINE_RUNNING', undefined],
    ['open', 'running', 'PIPELINE_RUNNING', undefined],
    ['open', 'success', 'MR_OPEN', undefined],
    ['open', 'unknown', 'MR_OPEN', undefined],
    ['open', 'failed', 'FAILED', undefined],
    ['merged', 'running', 'PIPELINE_RUNNING', undefined],
    ['merged', 'success', 'APPLIED', 'APPLIED'],
    ['merged', 'failed', 'FAILED', 'FAILED'],
    ['merged', 'canceled', 'FAILED', 'FAILED'],
    ['merged', 'unknown', 'UNKNOWN', undefined],
    ['closed', 'unknown', 'REJECTED', 'REJECTED'],
    ['closed', 'success', 'REJECTED', 'REJECTED'],
  ] as const)(
    'maps an MR %s with a %s pipeline to %s',
    (changeState, pipeline, display, persist) => {
      expect(
        trackChangeRequest({
          status: 'MR_OPEN',
          shadow: false,
          live: { changeState, pipeline },
        }),
      ).toEqual({ display, ...(persist ? { persist } : {}) });
    },
  );
});
