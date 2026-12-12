import { type DropItem } from '../src/core/dropK.js';
import { rat } from '../src/core/rational.js';
import { DEFAULT_CUTOFFS, type Course } from '../src/core/types.js';

/** Points to an exact rational; accepts up to 2 decimals. */
export const pts = (n: number) => rat(Math.round(n * 100), 100);

export const item = (id: string, earned: number, possible: number): DropItem => ({
  id,
  earned: pts(earned),
  possible: pts(possible),
});

/** A tiny course: each category has one assignment per listed point value. */
export function makeCourse(
  spec: { id: string; weight: number; drop?: number; points: number[] }[],
): Course {
  return {
    id: 'c1',
    name: 'Test course',
    cutoffs: DEFAULT_CUTOFFS.map((c) => ({ ...c })),
    categories: spec.map((c) => ({
      id: c.id,
      name: c.id,
      weight: c.weight,
      drop: c.drop ?? 0,
      assignments: c.points.map((p, i) => ({
        id: `${c.id}-${i + 1}`,
        name: `${c.id} ${i + 1}`,
        points: p * 100,
      })),
    })),
  };
}
