import { describe, expect, it } from 'vitest';
import {
  WhatIfError,
  categoryResult,
  compareStrategies,
  courseGrade,
  letterFor,
  percentToHundredths,
  whatIf,
} from '../src/core/grade.js';
import { rat, toFixed2 } from '../src/core/rational.js';
import type { Cutoff, ScoreEntry } from '../src/core/types.js';
import { makeCourse } from './helpers.js';

const graded = (points: number, extra: Partial<ScoreEntry> = {}): ScoreEntry => ({
  status: 'graded',
  earned: Math.round(points * 100),
  ...extra,
});

describe('letters and rounding', () => {
  const cutoffs: Cutoff[] = [
    { letter: 'A-', min: 90 },
    { letter: 'B+', min: 87 },
    { letter: 'F', min: 0 },
  ];

  it('rounds 89.995% up to 90.00 once, then applies the cutoff', () => {
    const h = percentToHundredths(rat(17999, 200));
    expect(h).toBe(9000n);
    expect(letterFor(h, cutoffs)).toBe('A-');
  });

  it('keeps 89.99% below the cutoff', () => {
    const h = percentToHundredths(rat(8999, 100));
    expect(h).toBe(8999n);
    expect(letterFor(h, cutoffs)).toBe('B+');
  });

  it('is independent of cutoff order and falls back to the lowest letter', () => {
    expect(letterFor(8700n, [...cutoffs].reverse())).toBe('B+');
    expect(letterFor(-5n, cutoffs)).toBe('F');
  });
});

describe('category and course grades', () => {
  it('drops excused work first: 4 items, one EX, drop 2 leaves 1 of the 3 graded', () => {
    const course = makeCourse([{ id: 'hw', weight: 100, drop: 2, points: [10, 10, 10, 10] }]);
    const scores = {
      'hw-1': graded(5),
      'hw-2': { status: 'excused' } as ScoreEntry,
      'hw-3': graded(9),
      'hw-4': graded(8),
    };
    const r = categoryResult(course.categories[0]!, scores, 'current');
    expect(r.excused).toEqual(['hw-2']);
    expect(r.items).toHaveLength(3);
    expect(r.effectiveDrop).toBe(2);
    expect(r.optimal.kept).toEqual(['hw-3']);
    expect(r.optimal.dropped).toEqual(['hw-1', 'hw-4']);
  });

  it('keeps one item when only 2 are graded and drop is 2', () => {
    const course = makeCourse([{ id: 'hw', weight: 100, drop: 2, points: [10, 10, 10] }]);
    const scores = { 'hw-1': graded(4), 'hw-2': graded(8) };
    const r = categoryResult(course.categories[0]!, scores, 'current');
    expect(r.effectiveDrop).toBe(1);
    expect(r.optimal.kept).toEqual(['hw-2']);
  });

  it('applies the late penalty before dropping', () => {
    const course = makeCourse([{ id: 'hw', weight: 100, points: [50] }]);
    course.categories[0]!.assignments[0]!.due = '2027-02-10T23:59:00Z';
    const scores = {
      'hw-1': graded(45, { submittedAt: '2027-02-12T10:00:00Z' }),
    };
    const r = courseGrade(course, scores, 'current');
    expect(toFixed2(r.percent!)).toBe('72.00');
    expect(r.categories[0]!.items[0]).toMatchObject({ daysLate: 2, penaltyPercent: 20 });
  });

  it('never penalises an assignment without a due date, whatever the submission time', () => {
    const course = makeCourse([{ id: 'hw', weight: 100, points: [50] }]);
    const scores = { 'hw-1': graded(45, { submittedAt: '2030-01-01T00:00:00Z' }) };
    const r = courseGrade(course, scores, 'current');
    expect(toFixed2(r.percent!)).toBe('90.00');
    expect(r.categories[0]!.items[0]).toMatchObject({ daysLate: 0, penaltyPercent: 0 });
  });

  it('renormalises weights over graded categories (current) and counts missing as 0 (projected)', () => {
    const course = makeCourse([
      { id: 'hw', weight: 30, points: [100] },
      { id: 'quiz', weight: 20, points: [100] },
      { id: 'lab', weight: 20, points: [100] },
      { id: 'exam', weight: 30, points: [100, 100] },
    ]);
    const scores = { 'hw-1': graded(80), 'quiz-1': graded(90), 'lab-1': graded(100) };
    const current = courseGrade(course, scores, 'current');
    // (30*0.8 + 20*0.9 + 20*1.0) / 70 = 62 / 70
    expect(current.percent).toEqual(rat(6200, 70));
    expect(toFixed2(current.percent!)).toBe('88.57');
    expect(current.letter).toBe('B+');
    const projected = courseGrade(course, scores, 'projected');
    expect(toFixed2(projected.percent!)).toBe('62.00');
    expect(projected.letter).toBe('D');
    expect(projected.categories[3]!.items.every((i) => i.assumedZero)).toBe(true);
  });

  it('has no grade when nothing is graded', () => {
    const course = makeCourse([{ id: 'hw', weight: 100, points: [10] }]);
    const g = courseGrade(course, {}, 'current');
    expect(g).toMatchObject({ percent: null, hundredths: null, letter: null });
  });

  it('shows the greedy alternative and its score for a category', () => {
    const course = makeCourse([{ id: 'hw', weight: 100, drop: 1, points: [10, 100, 50] }]);
    const scores = { 'hw-1': graded(2), 'hw-2': graded(30), 'hw-3': graded(40) };
    const r = courseGrade(course, scores, 'current').categories[0]!;
    expect(r.optimal.dropped).toEqual(['hw-2']);
    expect(r.greedy.dropped).toEqual(['hw-1']);
    expect(r.greedy.ratio).toEqual(rat(70, 150));
    const cmp = compareStrategies(course, scores);
    expect(cmp.categories).toHaveLength(1);
    expect(toFixed2(cmp.optimalPercent!)).toBe('70.00');
    expect(toFixed2(cmp.greedyPercent!)).toBe('46.67');
    expect([cmp.optimalLetter, cmp.greedyLetter]).toEqual(['C', 'F']);
  });
});

describe('what-if', () => {
  const course = makeCourse([
    { id: 'hw', weight: 50, points: [100] },
    { id: 'exam', weight: 50, points: [100] },
  ]);
  const scores = { 'hw-1': graded(84) };

  it('finds the minimum whole points for a B (80.00): 76', () => {
    expect(whatIf(course, scores, 'exam-1', 'B')).toEqual({ kind: 'points', points: 76 });
    const at = (p: number) =>
      courseGrade(course, { ...scores, 'exam-1': graded(p) }, 'current').hundredths;
    expect(at(75)).toBe(7950n);
    expect(at(76)).toBe(8000n);
  });

  it('reports an A (93.00) as unreachable', () => {
    expect(whatIf(course, scores, 'exam-1', 'A')).toEqual({ kind: 'unreachable' });
  });

  it('returns 0 when the target is already met', () => {
    expect(whatIf(course, scores, 'exam-1', 'F')).toEqual({ kind: 'points', points: 0 });
  });

  it('rejects graded, excused and unknown inputs', () => {
    expect(() => whatIf(course, scores, 'hw-1', 'B')).toThrow(WhatIfError);
    expect(() =>
      whatIf(course, { ...scores, 'exam-1': { status: 'excused' } }, 'exam-1', 'B'),
    ).toThrow(/excused/);
    expect(() => whatIf(course, scores, 'nope', 'B')).toThrow(/no assignment/);
    expect(() => whatIf(course, scores, 'exam-1', 'Z')).toThrow(/no letter/);
  });
});
