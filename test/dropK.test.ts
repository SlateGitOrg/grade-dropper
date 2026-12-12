import { describe, expect, it } from 'vitest';
import {
  type DropItem,
  bestDrop,
  compareIds,
  effectiveDrops,
  greedyDrop,
  keptRatio,
} from '../src/core/dropK.js';
import { cmp, rat, toFixed2, mul } from '../src/core/rational.js';
import { mulberry32 } from '../src/fixture/generate.js';
import { item, pts } from './helpers.js';

const percent = (r: ReturnType<typeof keptRatio>): string =>
  r ? toFixed2(mul(r, rat(100))) : 'none';

/** Reference answer: try every subset of size n-k, best ratio, then lexicographically smallest ids. */
function bruteForce(items: readonly DropItem[], k: number) {
  const keep = items.length - effectiveDrops(items.length, k);
  let best: { ids: string[]; ratio: ReturnType<typeof keptRatio> } | null = null;
  for (let mask = 0; mask < 1 << items.length; mask++) {
    const chosen = items.filter((_, i) => (mask >> i) & 1);
    if (chosen.length !== keep) continue;
    const ratio = keptRatio(chosen);
    const ids = chosen.map((c) => c.id).sort(compareIds);
    if (best === null || cmp(ratio!, best.ratio!) > 0) {
      best = { ids, ratio };
    } else if (cmp(ratio!, best.ratio!) === 0 && ids.join() < best.ids.join()) {
      best = { ids, ratio };
    }
  }
  return best!;
}

describe('bestDrop and greedyDrop', () => {
  const hand = [item('a', 2, 10), item('b', 30, 100), item('c', 40, 50)];

  it('beats lowest-percentage dropping by 23.33 points on the hand-built case', () => {
    const best = bestDrop(hand, 1);
    expect(best.dropped).toEqual(['b']);
    expect(best.ratio).toEqual(rat(42, 60));
    expect(percent(best.ratio)).toBe('70.00');
    const greedy = greedyDrop(hand, 1);
    expect(greedy.dropped).toEqual(['a']);
    expect(greedy.ratio).toEqual(rat(70, 150));
    expect(percent(greedy.ratio)).toBe('46.67');
  });

  it('matches brute force on 2,000 seeded instances of up to 12 items and k <= 3', () => {
    const rand = mulberry32(2027);
    const sizes = [5, 10, 20, 25, 50, 100];
    for (let t = 0; t < 2000; t++) {
      const n = 1 + Math.floor(rand() * 12);
      const k = Math.floor(rand() * 4);
      const ids = Array.from({ length: n }, (_, i) => `i${String(i).padStart(2, '0')}`);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [ids[i], ids[j]] = [ids[j]!, ids[i]!];
      }
      const items = ids.map((id) => {
        const possible = sizes[Math.floor(rand() * sizes.length)]!;
        return item(id, Math.floor(rand() * (possible + 1)), possible);
      });
      const got = bestDrop(items, k);
      const want = bruteForce(items, k);
      expect(cmp(got.ratio!, want.ratio!), `instance ${t}`).toBe(0);
      expect(got.kept, `instance ${t}`).toEqual(want.ids);
    }
  });

  it('breaks exact ties by assignment id, whatever the input order', () => {
    const a = [item('z', 5, 10), item('m', 5, 10), item('b', 5, 10)];
    expect(bestDrop(a, 1).dropped).toEqual(['z']);
    expect(bestDrop([...a].reverse(), 1).dropped).toEqual(['z']);
    expect(greedyDrop(a, 2).kept).toEqual(['b']);
  });

  it('keeps at least one item and shrinks k', () => {
    const two = [item('a', 5, 10), item('b', 9, 10)];
    expect(bestDrop(two, 2)).toMatchObject({ kept: ['b'], dropped: ['a'] });
    expect(effectiveDrops(0, 3)).toBe(0);
    expect(effectiveDrops(1, 3)).toBe(0);
    expect(bestDrop([item('only', 1, 4)], 5).kept).toEqual(['only']);
  });

  it('handles an empty category and all-zero scores', () => {
    expect(bestDrop([], 2)).toEqual({ kept: [], dropped: [], ratio: null });
    const zeros = [item('b', 0, 10), item('a', 0, 20), item('c', 0, 5)];
    expect(bestDrop(zeros, 1)).toMatchObject({ dropped: ['c'], ratio: rat(0) });
  });

  it('rejects invalid items and k', () => {
    expect(() => bestDrop([item('a', 1, 0)], 0)).toThrow(/positive possible/);
    expect(() => bestDrop([item('a', 1, 2), item('a', 1, 2)], 0)).toThrow(/duplicate/);
    expect(() => bestDrop([{ id: 'a', earned: pts(-1), possible: pts(2) }], 0)).toThrow(/negative/);
    expect(() => bestDrop([item('a', 1, 2)], -1)).toThrow(RangeError);
  });
});
