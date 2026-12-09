import { isBatchApplied, trackChangeRequest } from './tracking';

describe('trackChangeRequest', () => {
  it.each([
    ['PENDING_APPROVAL', false, 'PENDING_APPROVAL'],
    ['APPLIED', false, 'APPLIED'],
    ['MERGED', false, 'MERGED'],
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
    // Merged: final and no longer blocking, whatever the pre-merge pipeline said; the apply is not observed here.
    ['merged', 'running', 'MERGED', 'MERGED'],
    ['merged', 'success', 'MERGED', 'MERGED'],
    ['merged', 'failed', 'MERGED', 'MERGED'],
    ['merged', 'canceled', 'MERGED', 'MERGED'],
    ['merged', 'unknown', 'MERGED', 'MERGED'],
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

describe('isBatchApplied', () => {
  const batch = {
    apisToEnable: ['a.googleapis.com'],
    apisToDisable: ['b.googleapis.com'],
  };

  it.each([
    [
      'every enable on, every disable off',
      ['A.googleapis.com', 'c.googleapis.com'],
      true,
    ],
    ['an enable still off', ['c.googleapis.com'], false],
    ['a disable still on', ['a.googleapis.com', 'b.googleapis.com'], false],
  ])('is %s → %s', (_name, enabled, expected) => {
    expect(isBatchApplied(batch, enabled)).toBe(expected);
  });
});
