/** Exact rational numbers on BigInt. The denominator is always positive and the fraction reduced. */
export interface Rat {
  readonly n: bigint;
  readonly d: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    [x, y] = [y, x % y];
  }
  return x;
}

export function rat(n: bigint | number, d: bigint | number = 1n): Rat {
  const num = BigInt(n);
  const den = BigInt(d);
  if (den === 0n) throw new RangeError('rational with a zero denominator');
  const g = gcd(num, den) || 1n;
  const sign = den < 0n ? -1n : 1n;
  return { n: (sign * num) / g, d: (sign * den) / g };
}

export const ZERO: Rat = rat(0);

export function add(a: Rat, b: Rat): Rat {
  return rat(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function sub(a: Rat, b: Rat): Rat {
  return rat(a.n * b.d - b.n * a.d, a.d * b.d);
}

export function mul(a: Rat, b: Rat): Rat {
  return rat(a.n * b.n, a.d * b.d);
}

export function div(a: Rat, b: Rat): Rat {
  if (b.n === 0n) throw new RangeError('division by zero');
  return rat(a.n * b.d, a.d * b.n);
}

/** Returns -1, 0 or 1. Denominators are positive, so cross-multiplication is exact. */
export function cmp(a: Rat, b: Rat): -1 | 0 | 1 {
  const l = a.n * b.d;
  const r = b.n * a.d;
  return l < r ? -1 : l > r ? 1 : 0;
}

export function sum(values: readonly Rat[]): Rat {
  return values.reduce(add, ZERO);
}

export function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/**
 * Rounds a rational to `places` decimal places, ties toward positive infinity (half-up),
 * and returns the result as an integer count of 10^-places units.
 */
export function roundHalfUp(a: Rat, places: number): bigint {
  const scale = 10n ** BigInt(places);
  return floorDiv(2n * a.n * scale + a.d, 2n * a.d);
}

/** Formats an integer count of hundredths as a fixed two-decimal string. */
export function formatHundredths(h: bigint): string {
  const neg = h < 0n;
  const abs = neg ? -h : h;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

/** Rounds half-up to two decimals and formats, e.g. 17999/200 -> "89.995" -> "90.00". */
export function toFixed2(a: Rat): string {
  return formatHundredths(roundHalfUp(a, 2));
}
