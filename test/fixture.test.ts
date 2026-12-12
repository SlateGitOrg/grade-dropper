import { describe, expect, it } from 'vitest';
import { type ItemView, compareStrategies, courseGrade } from '../src/core/grade.js';
import { add, cmp, div, mul, rat } from '../src/core/rational.js';
import {
  EXCUSED_RATE,
  FIXTURE_SEED,
  generateFixture,
  mulberry32,
  plantedStudentIndexes,
} from '../src/fixture/generate.js';

const fx = generateFixture();

/** Exact ratio of a set of items. */
function ratioOf(items: readonly ItemView[]) {
  let e = rat(0);
  let p = rat(0);
  for (const i of items) {
    e = add(e, i.earned);
    p = add(p, i.possible);
  }
  return div(e, p);
}

/** Best kept ratio by trying every subset of the right size. */
function bruteBest(items: readonly ItemView[], keep: number) {
  let best = rat(-1);
  for (let mask = 0; mask < 1 << items.length; mask++) {
    const chosen = items.filter((_, i) => (mask >> i) & 1);
    if (chosen.length !== keep) continue;
    const r = ratioOf(chosen);
    if (cmp(r, best) > 0) best = r;
  }
  return best;
}

/** Lowest-percentage dropping, recomputed independently of greedyDrop. */
function bruteGreedy(items: readonly ItemView[], drops: number) {
  const byPercent = [...items].sort(
    (a, b) => cmp(mul(a.earned, b.possible), mul(b.earned, a.possible)) || (a.id < b.id ? 1 : -1),
  );
  return ratioOf(byPercent.slice(drops));
}

describe('seeded fixture', () => {
  it('is deterministic for a seed', () => {
    expect(mulberry32(13)()).toBe(mulberry32(13)());
    expect(JSON.stringify(generateFixture(FIXTURE_SEED))).toBe(JSON.stringify(fx));
    expect(JSON.stringify(generateFixture(14))).not.toBe(JSON.stringify(fx));
  });

  it('matches the specified course shape', () => {
    expect(fx.students).toHaveLength(120);
    const [hw, quiz, lab, exam] = fx.course.categories;
    expect([hw?.weight, quiz?.weight, lab?.weight, exam?.weight]).toEqual([30, 20, 20, 30]);
    expect([hw?.drop, quiz?.drop]).toEqual([2, 1]);
    expect(hw?.assignments.map((a) => a.points / 100).every((p) => [10, 20, 50].includes(p))).toBe(
      true,
    );
    expect(hw?.assignments).toHaveLength(10);
    expect(quiz?.assignments.map((a) => a.points / 100).every((p) => [10, 25].includes(p))).toBe(
      true,
    );
    expect(lab?.assignments).toHaveLength(6);
    expect(exam?.assignments.map((a) => a.points)).toEqual([10000, 10000]);
    expect(fx.students[41]?.label).toBe('Student 042, Section B');
  });

  it('injects roughly the stated late, excused and missing rates', () => {
    const entries = fx.students.flatMap((s) => Object.values(s.scores));
    const share = (f: (e: (typeof entries)[number]) => boolean): number =>
      entries.filter(f).length / entries.length;
    expect(share((e) => e.status === 'excused')).toBeGreaterThan(EXCUSED_RATE - 0.015);
    expect(share((e) => e.status === 'excused')).toBeLessThan(EXCUSED_RATE + 0.015);
    expect(share((e) => e.status === 'missing')).toBeGreaterThan(0.005);
    expect(share((e) => e.status === 'missing')).toBeLessThan(0.04);
    expect(share((e) => e.submittedAt !== undefined)).toBeGreaterThan(0.05);
    expect(share((e) => e.submittedAt !== undefined)).toBeLessThan(0.1);
  });

  it('plants 15 students for whom greedy drops the wrong scores', () => {
    expect(plantedStudentIndexes()).toHaveLength(15);
    expect(fx.planted).toHaveLength(15);
    const differing = fx.students
      .filter((s) =>
        courseGrade(fx.course, s.scores, 'current').categories.some((c) => {
          if (c.items.length === 0) return false;
          const keep = c.items.length - c.effectiveDrop;
          return cmp(bruteBest(c.items, keep), bruteGreedy(c.items, c.effectiveDrop)) !== 0;
        }),
      )
      .map((s) => s.studentId);
    const viaCompare = fx.students
      .filter((s) => compareStrategies(fx.course, s.scores).categories.length > 0)
      .map((s) => s.studentId);
    expect(differing).toEqual(viaCompare);
    for (const id of fx.planted) expect(differing).toContain(id);
  });
});
