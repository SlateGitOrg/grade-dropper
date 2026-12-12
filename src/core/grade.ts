import { type DropItem, type DropResult, bestDrop, effectiveDrops, greedyDrop } from './dropK.js';
import { applyLatePenalty, daysLate, penaltyPercent } from './late.js';
import { type Rat, ZERO, add, cmp, div, mul, rat, roundHalfUp } from './rational.js';
import type { Assignment, Category, Course, Cutoff, ScoreEntry } from './types.js';

/** `current` ignores ungraded work; `projected` counts it as zero. */
export type GradeMode = 'current' | 'projected';

export interface ItemView {
  id: string;
  name: string;
  /** Earned points after the late penalty. */
  earned: Rat;
  possible: Rat;
  rawEarned: Rat;
  daysLate: number;
  penaltyPercent: number;
  /** True when the item is an ungraded assignment counted as zero (projected mode). */
  assumedZero: boolean;
}

export interface CategoryResult {
  id: string;
  name: string;
  weight: number;
  configuredDrop: number;
  effectiveDrop: number;
  items: ItemView[];
  excused: string[];
  optimal: DropResult;
  greedy: DropResult;
}

export interface CourseGrade {
  mode: GradeMode;
  categories: CategoryResult[];
  /** Weighted course percent, exact. Null when no category has any graded work. */
  percent: Rat | null;
  /** Percent rounded once, half-up, to hundredths (9000 = 90.00%). */
  hundredths: bigint | null;
  letter: string | null;
}

function parseInstant(text: string | undefined): number | null {
  if (text === undefined) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

function itemFor(
  assignment: Assignment,
  entry: ScoreEntry | undefined,
  mode: GradeMode,
): ItemView | null {
  const possible = rat(assignment.points, 100);
  if (entry?.status === 'excused') return null;
  if (entry?.status === 'graded' && entry.earned !== undefined) {
    const raw = rat(entry.earned, 100);
    const due = parseInstant(assignment.due);
    const submitted = parseInstant(entry.submittedAt);
    const days =
      due !== null && submitted !== null ? daysLate(due, submitted, entry.extensionHours ?? 0) : 0;
    return {
      id: assignment.id,
      name: assignment.name,
      earned: applyLatePenalty(raw, days),
      possible,
      rawEarned: raw,
      daysLate: days,
      penaltyPercent: penaltyPercent(days),
      assumedZero: false,
    };
  }
  if (mode === 'current') return null;
  return {
    id: assignment.id,
    name: assignment.name,
    earned: ZERO,
    possible,
    rawEarned: ZERO,
    daysLate: 0,
    penaltyPercent: 0,
    assumedZero: true,
  };
}

const toDropItem = (v: ItemView): DropItem => ({
  id: v.id,
  earned: v.earned,
  possible: v.possible,
});

export function categoryResult(
  category: Category,
  scores: Readonly<Record<string, ScoreEntry>>,
  mode: GradeMode,
): CategoryResult {
  const items: ItemView[] = [];
  const excused: string[] = [];
  for (const a of category.assignments) {
    const entry = scores[a.id];
    if (entry?.status === 'excused') {
      excused.push(a.id);
      continue;
    }
    const view = itemFor(a, entry, mode);
    if (view) items.push(view);
  }
  const dropItems = items.map(toDropItem);
  return {
    id: category.id,
    name: category.name,
    weight: category.weight,
    configuredDrop: category.drop,
    effectiveDrop: effectiveDrops(items.length, category.drop),
    items,
    excused,
    optimal: bestDrop(dropItems, category.drop),
    greedy: greedyDrop(dropItems, category.drop),
  };
}

/** Rounds a percent (a rational in 0..100) once, half-up, to 2 dp, as an integer of hundredths. */
export function percentToHundredths(percent: Rat): bigint {
  return roundHalfUp(percent, 2);
}

/** Highest letter whose cutoff is met by the rounded percent. Cutoffs may be in any order. */
export function letterFor(hundredths: bigint, cutoffs: readonly Cutoff[]): string {
  const ordered = [...cutoffs].sort((a, b) => b.min - a.min);
  for (const c of ordered) {
    if (hundredths >= BigInt(Math.round(c.min * 100))) return c.letter;
  }
  return ordered[ordered.length - 1]?.letter ?? '';
}

/** Weighted course percent from per-category ratios; weights renormalise over non-null ones. */
export function weightedPercent(
  parts: readonly { weight: number; ratio: Rat | null }[],
): Rat | null {
  let num = ZERO;
  let den = ZERO;
  for (const p of parts) {
    if (p.ratio === null) continue;
    num = add(num, mul(rat(p.weight), p.ratio));
    den = add(den, rat(p.weight));
  }
  if (den.n === 0n) return null;
  return mul(div(num, den), rat(100));
}

export function courseGrade(
  course: Course,
  scores: Readonly<Record<string, ScoreEntry>>,
  mode: GradeMode,
): CourseGrade {
  const categories = course.categories.map((c) => categoryResult(c, scores, mode));
  const percent = weightedPercent(
    categories.map((c) => ({ weight: c.weight, ratio: c.optimal.ratio })),
  );
  const hundredths = percent === null ? null : percentToHundredths(percent);
  return {
    mode,
    categories,
    percent,
    hundredths,
    letter: hundredths === null ? null : letterFor(hundredths, course.cutoffs),
  };
}

export type WhatIfResult = { kind: 'points'; points: number } | { kind: 'unreachable' };

export class WhatIfError extends Error {
  constructor(
    readonly code: 'unknown-assignment' | 'unknown-letter' | 'already-graded' | 'excused',
    message: string,
  ) {
    super(message);
    this.name = 'WhatIfError';
  }
}

/**
 * Smallest whole number of points on an ungraded assignment that lifts the current grade to the
 * target letter, assuming an on-time submission. The grade is monotone in the score, so a binary
 * search over 0..points finds the threshold.
 */
export function whatIf(
  course: Course,
  scores: Readonly<Record<string, ScoreEntry>>,
  assignmentId: string,
  targetLetter: string,
): WhatIfResult {
  const assignment = course.categories
    .flatMap((c) => c.assignments)
    .find((a) => a.id === assignmentId);
  if (!assignment) throw new WhatIfError('unknown-assignment', `no assignment ${assignmentId}`);
  const cutoff = course.cutoffs.find((c) => c.letter === targetLetter);
  if (!cutoff) throw new WhatIfError('unknown-letter', `no letter ${targetLetter}`);
  const existing = scores[assignmentId];
  if (existing?.status === 'graded') {
    throw new WhatIfError('already-graded', `${assignmentId} is already graded`);
  }
  if (existing?.status === 'excused') {
    throw new WhatIfError('excused', `${assignmentId} is excused`);
  }
  const need = BigInt(Math.round(cutoff.min * 100));
  const reaches = (points: number): boolean => {
    const trial = {
      ...scores,
      [assignmentId]: { status: 'graded', earned: points * 100 } as ScoreEntry,
    };
    const h = courseGrade(course, trial, 'current').hundredths;
    return h !== null && h >= need;
  };
  let hi = Math.floor(assignment.points / 100);
  if (!reaches(hi)) return { kind: 'unreachable' };
  let lo = 0;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (reaches(mid)) hi = mid;
    else lo = mid + 1;
  }
  return { kind: 'points', points: lo };
}

/** Percentage-point gap between two kept ratios (optimal minus greedy), exact. */
export function ratioGap(optimal: Rat | null, greedy: Rat | null): Rat {
  if (optimal === null || greedy === null) return ZERO;
  return mul(add(optimal, mul(greedy, rat(-1))), rat(100));
}

export interface StrategyDifference {
  categoryId: string;
  optimal: Rat;
  greedy: Rat;
}

export interface StrategyComparison {
  /** Categories whose score changes when lowest-percentage dropping is replaced by the best drop. */
  categories: StrategyDifference[];
  optimalPercent: Rat | null;
  greedyPercent: Rat | null;
  optimalLetter: string | null;
  greedyLetter: string | null;
}

/** Recomputes the current grade with greedy dropping and lists everything that differs. */
export function compareStrategies(
  course: Course,
  scores: Readonly<Record<string, ScoreEntry>>,
): StrategyComparison {
  const grade = courseGrade(course, scores, 'current');
  const greedyPercent = weightedPercent(
    grade.categories.map((c) => ({ weight: c.weight, ratio: c.greedy.ratio })),
  );
  const categories: StrategyDifference[] = [];
  for (const c of grade.categories) {
    const { ratio: optimal } = c.optimal;
    const { ratio: greedy } = c.greedy;
    if (optimal !== null && greedy !== null && cmp(optimal, greedy) !== 0) {
      categories.push({ categoryId: c.id, optimal, greedy });
    }
  }
  const greedyHundredths = greedyPercent === null ? null : percentToHundredths(greedyPercent);
  return {
    categories,
    optimalPercent: grade.percent,
    greedyPercent,
    optimalLetter: grade.letter,
    greedyLetter: greedyHundredths === null ? null : letterFor(greedyHundredths, course.cutoffs),
  };
}
