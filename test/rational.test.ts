import { describe, expect, it } from 'vitest';
import {
  add,
  cmp,
  div,
  formatHundredths,
  mul,
  rat,
  roundHalfUp,
  sub,
  sum,
  toFixed2,
} from '../src/core/rational.js';

describe('rational', () => {
  it('reduces and keeps the denominator positive', () => {
    expect(rat(6, -8)).toEqual({ n: -3n, d: 4n });
    expect(rat(0, 5)).toEqual({ n: 0n, d: 1n });
  });

  it('rejects a zero denominator', () => {
    expect(() => rat(1, 0)).toThrow(RangeError);
    expect(() => div(rat(1), rat(0))).toThrow(RangeError);
  });

  it('does exact arithmetic where floats drift', () => {
    const tenth = rat(1, 10);
    expect(add(add(tenth, tenth), tenth)).toEqual(rat(3, 10));
    expect(sub(rat(1, 3), rat(1, 6))).toEqual(rat(1, 6));
    expect(mul(rat(2, 3), rat(3, 4))).toEqual(rat(1, 2));
    expect(sum([rat(1, 2), rat(1, 3), rat(1, 6)])).toEqual(rat(1));
  });

  it('compares by cross-multiplication', () => {
    expect(cmp(rat(1, 3), rat(2, 6))).toBe(0);
    expect(cmp(rat(1, 3), rat(1, 2))).toBe(-1);
    expect(cmp(rat(-1, 3), rat(-1, 2))).toBe(1);
  });

  it('rounds half-up at the third decimal', () => {
    expect(roundHalfUp(rat(17999, 200), 2)).toBe(9000n);
    expect(roundHalfUp(rat(8999, 100), 2)).toBe(8999n);
    expect(roundHalfUp(rat(1, 200), 2)).toBe(1n);
    expect(roundHalfUp(rat(-1, 200), 2)).toBe(0n);
    expect(roundHalfUp(rat(-3, 200), 2)).toBe(-1n);
  });

  it('formats hundredths as two decimals', () => {
    expect(formatHundredths(5n)).toBe('0.05');
    expect(formatHundredths(-1234n)).toBe('-12.34');
    expect(toFixed2(rat(2, 3))).toBe('0.67');
    expect(toFixed2(rat(17999, 200))).toBe('90.00');
  });
});
