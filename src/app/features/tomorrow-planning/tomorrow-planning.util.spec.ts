import { getTomorrowDateStr, isTaskCompletionAllowed } from './tomorrow-planning.util';

describe('tomorrow planning helpers', () => {
  it('computes logical tomorrow across month and year boundaries', () => {
    expect(getTomorrowDateStr('2026-12-31')).toBe('2027-01-01');
    expect(getTomorrowDateStr('2028-02-28')).toBe('2028-02-29');
  });

  it('blocks completing a running task only in the Tomorrow planning view', () => {
    expect(isTaskCompletionAllowed(true, true)).toBeFalse();
    expect(isTaskCompletionAllowed(true, false)).toBeTrue();
    expect(isTaskCompletionAllowed(false, true)).toBeTrue();
    expect(isTaskCompletionAllowed(false, false)).toBeTrue();
  });
});
