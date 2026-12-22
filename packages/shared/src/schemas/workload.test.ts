import { describe, expect, it } from 'vitest';
import { tuWarningLevel } from './workload';

const tu = (remaining: number, flags: { done?: boolean; paused?: boolean } = {}) => ({
  remaining,
  done: flags.done ?? false,
  paused: flags.paused ?? false,
});

describe('warnings before the end of the TU term (2026-12-19)', () => {
  it('reaches 5, 2 and 1 working days left; the last day stays at 1', () => {
    expect([6, 5, 4, 3, 2, 1, 0].map((days) => tuWarningLevel(tu(days)))).toEqual([
      null,
      5,
      5,
      5,
      2,
      1,
      1,
    ]);
  });

  it('says nothing once done, while paused or when already overdue', () => {
    expect(tuWarningLevel(tu(1, { done: true }))).toBeNull();
    expect(tuWarningLevel(tu(1, { paused: true }))).toBeNull();
    expect(tuWarningLevel(tu(-1))).toBeNull();
  });
});
