import { diffToggleBatch } from './batch';
import { mergeProjectApis } from './merge';
import { testCatalog } from './testCatalog';

const catalog = testCatalog([
  { service: 'base.googleapis.com', tier: 'allowed' },
  {
    service: 'needsbase.googleapis.com',
    tier: 'allowed',
    dependencies: ['base.googleapis.com'],
  },
  { service: 'pricey.googleapis.com', tier: 'allowed', costImpact: 'high' },
  { service: 'other.googleapis.com', tier: 'allowed' },
  { service: 'restricted.googleapis.com', tier: 'restricted' },
  { service: 'forbidden.googleapis.com', tier: 'forbidden' },
  { service: 'locked.googleapis.com', tier: 'locked' },
]);
const rows = (enabled: string[], canToggle = true, pending = [] as never[]) =>
  mergeProjectApis({
    enabledServices: enabled,
    catalog,
    exceptions: [],
    pending,
    now: new Date('2026-12-06T00:00:00Z'),
    canToggle,
  });

describe('diffToggleBatch', () => {
  it('returns sorted, de-duplicated, disjoint lists and a summary', () => {
    const diff = diffToggleBatch(rows(['other.googleapis.com']), [
      { service: 'pricey.googleapis.com', enable: true },
      { service: 'base.googleapis.com', enable: true },
      { service: 'base.googleapis.com', enable: true },
      { service: 'other.googleapis.com', enable: false },
    ]);

    expect(diff.ok).toBe(true);
    expect(diff.apisToEnable).toEqual([
      'base.googleapis.com',
      'pricey.googleapis.com',
    ]);
    expect(diff.apisToDisable).toEqual(['other.googleapis.com']);
    expect(diff.summary).toBe('+2 / -1');
    expect(diff.refusals).toEqual([]);
  });

  it.each([
    ['restricted.googleapis.com', true, 'restricted'],
    ['forbidden.googleapis.com', true, 'forbidden'],
    ['locked.googleapis.com', false, 'locked'],
    ['unknown.googleapis.com', true, 'unknown-service'],
  ])('refuses %s (enable %s): %s', (service, enable, reason) => {
    const diff = diffToggleBatch(rows(['locked.googleapis.com']), [
      { service, enable },
      { service: 'base.googleapis.com', enable: true },
    ]);

    expect(diff.refusals).toEqual([{ service, reason }]);
    expect(diff.ok).toBe(false);
    expect(diff.apisToEnable).toEqual(['base.googleapis.com']);
  });

  it('refuses every toggle for a read-only user', () => {
    const diff = diffToggleBatch(rows([], false), [
      { service: 'base.googleapis.com', enable: true },
    ]);

    expect(diff.refusals).toEqual([
      { service: 'base.googleapis.com', reason: 'read-only' },
    ]);
  });

  it('refuses a service staged both ways', () => {
    const diff = diffToggleBatch(rows([]), [
      { service: 'base.googleapis.com', enable: true },
      { service: 'base.googleapis.com', enable: false },
    ]);

    expect(diff.refusals).toEqual([
      { service: 'base.googleapis.com', reason: 'conflicting' },
    ]);
    expect(diff.apisToEnable).toEqual([]);
  });

  it('refuses a service with a change already pending', () => {
    const diff = diffToggleBatch(
      rows([], true, [
        { service: 'base.googleapis.com', action: 'enable' },
      ] as never[]),
      [{ service: 'base.googleapis.com', enable: true }],
    );

    expect(diff.refusals).toEqual([
      { service: 'base.googleapis.com', reason: 'pending' },
    ]);
  });

  it('reports a toggle to the current state as a no-op, and an empty batch as an error', () => {
    const diff = diffToggleBatch(rows(['base.googleapis.com']), [
      { service: 'base.googleapis.com', enable: true },
      { service: 'other.googleapis.com', enable: false },
    ]);

    expect(diff.noOps).toEqual([
      { service: 'base.googleapis.com', reason: 'already-enabled' },
      { service: 'other.googleapis.com', reason: 'already-disabled' },
    ]);
    expect(diff.ok).toBe(false);
    expect(diff.error).toBe('empty-batch');
  });

  it('warns when disabling an API that enabled APIs depend on', () => {
    const diff = diffToggleBatch(
      rows(['base.googleapis.com', 'needsbase.googleapis.com']),
      [{ service: 'base.googleapis.com', enable: false }],
    );

    expect(diff.ok).toBe(true);
    expect(diff.warnings).toEqual([
      {
        service: 'base.googleapis.com',
        code: 'dependents-enabled',
        services: ['needsbase.googleapis.com'],
      },
    ]);
  });

  it('does not warn when the dependents are disabled in the same batch', () => {
    const diff = diffToggleBatch(
      rows(['base.googleapis.com', 'needsbase.googleapis.com']),
      [
        { service: 'base.googleapis.com', enable: false },
        { service: 'needsbase.googleapis.com', enable: false },
      ],
    );

    expect(diff.warnings).toEqual([]);
  });

  it('warns when enabling an API whose dependencies stay disabled, without adding them', () => {
    const missing = diffToggleBatch(rows([]), [
      { service: 'needsbase.googleapis.com', enable: true },
    ]);
    const together = diffToggleBatch(rows([]), [
      { service: 'needsbase.googleapis.com', enable: true },
      { service: 'base.googleapis.com', enable: true },
    ]);

    expect(missing.warnings).toEqual([
      {
        service: 'needsbase.googleapis.com',
        code: 'missing-dependencies',
        services: ['base.googleapis.com'],
      },
    ]);
    expect(missing.apisToEnable).toEqual(['needsbase.googleapis.com']);
    expect(together.warnings).toEqual([]);
  });

  it('warns when enabling a high-cost API', () => {
    const diff = diffToggleBatch(rows([]), [
      { service: 'pricey.googleapis.com', enable: true },
    ]);

    expect(diff.warnings).toEqual([
      { service: 'pricey.googleapis.com', code: 'high-cost' },
    ]);
  });
});
