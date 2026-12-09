import { changeBatchRequestSchema, exceptionRequestSchema } from './rest';

describe('REST v1 request contracts', () => {
  it('accepts a batch of toggles with an optional reason', () => {
    expect(
      changeBatchRequestSchema.safeParse({
        toggles: [{ service: 'a.googleapis.com', enable: true }],
        reason: 'why',
      }).success,
    ).toBe(true);
    expect(changeBatchRequestSchema.safeParse({ toggles: [] }).success).toBe(
      false,
    );
  });

  it('refuses an exception request whose justification is empty or blank', () => {
    expect(
      exceptionRequestSchema.safeParse({
        service: 'a.googleapis.com',
        justification: '   ',
      }).success,
    ).toBe(false);
    const parsed = exceptionRequestSchema.parse({
      service: 'a.googleapis.com',
      justification: '  models, spend, data class  ',
    });
    expect(parsed.justification).toBe('models, spend, data class');
  });

  it('refuses unknown properties and an over-long justification', () => {
    expect(
      exceptionRequestSchema.safeParse({
        service: 'a.googleapis.com',
        justification: 'ok',
        extra: 1,
      }).success,
    ).toBe(false);
    expect(
      exceptionRequestSchema.safeParse({
        service: 'a.googleapis.com',
        justification: 'x'.repeat(2001),
      }).success,
    ).toBe(false);
  });
});
