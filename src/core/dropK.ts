import { type Rat, ZERO, cmp, mul, rat, sub, sum } from './rational.js';

/** One graded item of a category. Both amounts are exact, in points. */
export interface DropItem {
  readonly id: string;
  readonly earned: Rat;
  readonly possible: Rat;
}

export interface DropResult {
  /** Ids kept, in ascending id order. */
  readonly kept: readonly string[];
  /** Ids dropped, in ascending id order. */
  readonly dropped: readonly string[];
  /** Kept ratio sum(earned)/sum(possible), or null when there is nothing to keep. */
  readonly ratio: Rat | null;
}

export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Number of drops that can actually happen: at least one item always stays. */
export function effectiveDrops(itemCount: number, k: number): number {
  if (!Number.isInteger(k) || k < 0) throw new RangeError(`k must be a non-negative integer: ${k}`);
  return Math.max(0, Math.min(k, itemCount - 1));
}

function validate(items: readonly DropItem[]): void {
  const seen = new Set<string>();
  for (const it of items) {
    if (seen.has(it.id)) throw new RangeError(`duplicate item id ${it.id}`);
    seen.add(it.id);
    if (it.possible.n <= 0n) throw new RangeError(`item ${it.id} needs positive possible points`);
    if (it.earned.n < 0n) throw new RangeError(`item ${it.id} has negative earned points`);
  }
}

export function keptRatio(items: readonly DropItem[]): Rat | null {
  if (items.length === 0) return null;
  const earned = sum(items.map((i) => i.earned));
  const possible = sum(items.map((i) => i.possible));
  return rat(earned.n * possible.d, earned.d * possible.n);
}

function finish(items: readonly DropItem[], keptIds: ReadonlySet<string>): DropResult {
  const kept = items.filter((i) => keptIds.has(i.id));
  const dropped = items.filter((i) => !keptIds.has(i.id));
  return {
    kept: kept.map((i) => i.id).sort(compareIds),
    dropped: dropped.map((i) => i.id).sort(compareIds),
    ratio: keptRatio(kept),
  };
}

/**
 * Drops the k items that maximise sum(earned)/sum(possible) over the kept items.
 *
 * Dinkelbach's method: for a trial ratio q, keeping the top n-k items by `earned - q * possible`
 * maximises sum(earned - q * possible). If that maximum is positive the kept ratio beats q, so q
 * moves up to the new ratio; when it no longer increases q is optimal. All arithmetic is exact.
 * Among optimal sets the one with the smallest ids is returned (ties on the score `earned - q *
 * possible` go to the smaller id), which makes the answer unique.
 */
export function bestDrop(items: readonly DropItem[], k: number): DropResult {
  validate(items);
  const keep = items.length - effectiveDrops(items.length, k);
  if (items.length === 0) return { kept: [], dropped: [], ratio: null };
  let q: Rat = ZERO;
  for (;;) {
    const scored = items.map((it) => ({ it, score: sub(it.earned, mul(q, it.possible)) }));
    scored.sort((a, b) => cmp(b.score, a.score) || compareIds(a.it.id, b.it.id));
    const chosen = scored.slice(0, keep).map((s) => s.it);
    const next = keptRatio(chosen);
    if (next === null || cmp(next, q) <= 0) {
      return finish(items, new Set(chosen.map((i) => i.id)));
    }
    q = next;
  }
}

/** The drop most LMSs apply: discard the k lowest percentages (on equal percentages the larger id is dropped, matching bestDrop's keep-smaller-ids rule). */
export function greedyDrop(items: readonly DropItem[], k: number): DropResult {
  validate(items);
  const drops = effectiveDrops(items.length, k);
  const ordered = [...items].sort(
    (a, b) => cmp(mul(a.earned, b.possible), mul(b.earned, a.possible)) || compareIds(b.id, a.id),
  );
  const droppedIds = new Set(ordered.slice(0, drops).map((i) => i.id));
  return finish(items, new Set(items.filter((i) => !droppedIds.has(i.id)).map((i) => i.id)));
}
