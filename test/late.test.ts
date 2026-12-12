import { describe, expect, it } from 'vitest';
import { applyLatePenalty, daysLate, penaltyPercent } from '../src/core/late.js';
import { rat, toFixed2 } from '../src/core/rational.js';

const due = Date.parse('2027-02-10T23:59:00Z');
const penalised = (submitted: string, extension = 0): string =>
  toFixed2(applyLatePenalty(rat(45), daysLate(due, Date.parse(submitted), extension)));

describe('late penalties', () => {
  it('charges 10% per started day: 2 days late turns 45 into 36.00', () => {
    expect(daysLate(due, Date.parse('2027-02-12T10:00:00Z'))).toBe(2);
    expect(penaltyPercent(2)).toBe(20);
    expect(penalised('2027-02-12T10:00:00Z')).toBe('36.00');
  });

  it('forgives anything inside the 15-minute grace', () => {
    expect(penalised('2027-02-11T00:10:00Z')).toBe('45.00');
    expect(daysLate(due, due + 15 * 60_000)).toBe(0);
    expect(daysLate(due, due + 15 * 60_000 + 1)).toBe(1);
  });

  it('caps the penalty at 50%: 6 days late gives 22.50', () => {
    expect(daysLate(due, Date.parse('2027-02-16T00:00:00Z'))).toBe(6);
    expect(penalised('2027-02-16T00:00:00Z')).toBe('22.50');
    expect(penaltyPercent(40)).toBe(50);
  });

  it('moves the due time by the student extension', () => {
    expect(daysLate(due, Date.parse('2027-02-12T10:00:00Z'), 48)).toBe(0);
    expect(penalised('2027-02-12T10:00:00Z', 24)).toBe('40.50');
  });

  it('never rewards early work', () => {
    expect(daysLate(due, due - 5 * 86_400_000)).toBe(0);
    expect(penaltyPercent(-3)).toBe(0);
  });
});
