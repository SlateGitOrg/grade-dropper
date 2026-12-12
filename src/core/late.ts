import { type Rat, mul, rat } from './rational.js';

export const GRACE_MS = 15 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const PENALTY_PERCENT_PER_DAY = 10;
export const PENALTY_CAP_PERCENT = 50;

/**
 * Whole days late: ceil((submitted - due) / 24 h), or 0 when submitted within the 15-minute
 * grace. An extension moves the due time later by `extensionHours`.
 */
export function daysLate(dueMs: number, submittedMs: number, extensionHours = 0): number {
  const effectiveDue = dueMs + extensionHours * 3_600_000;
  const late = submittedMs - effectiveDue;
  if (late <= GRACE_MS) return 0;
  return Math.ceil(late / DAY_MS);
}

/** Percent of earned points removed: 10 per day, capped at 50. */
export function penaltyPercent(days: number): number {
  return Math.min(PENALTY_CAP_PERCENT, PENALTY_PERCENT_PER_DAY * Math.max(0, days));
}

/** Earned points after the late penalty, exactly (it may not be a whole number of hundredths). */
export function applyLatePenalty(earned: Rat, days: number): Rat {
  return mul(earned, rat(100 - penaltyPercent(days), 100));
}
