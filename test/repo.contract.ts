import { describe, expect, it } from 'vitest';
import type { Repos } from '../src/server/repo/types.js';
import type { StudentScores } from '../src/core/types.js';
import { makeCourse } from './helpers.js';

const student = (id: string, label: string): StudentScores => ({
  courseId: 'c1',
  studentId: id,
  label,
  scores: { 'hw-1': { status: 'graded', earned: 800 } },
  updatedAt: '2027-03-01T00:00:00.000Z',
});

/** Behaviour every repository implementation must share. `make` returns a fresh, empty store. */
export function repoContract(
  name: string,
  make: () => Promise<Repos & { cleanup?: () => Promise<void> }>,
  skip = false,
) {
  describe.skipIf(skip)(`${name} repositories`, () => {
    const withRepos = async (fn: (r: Repos) => Promise<void>): Promise<void> => {
      const repos = await make();
      try {
        await fn(repos);
      } finally {
        await repos.cleanup?.();
      }
    };

    it('creates a course once and returns copies', () =>
      withRepos(async ({ courses }) => {
        const course = makeCourse([{ id: 'hw', weight: 100, points: [10, 10] }]);
        expect(await courses.create(course)).toBe(true);
        expect(await courses.create(course)).toBe(false);
        const got = await courses.get('c1');
        expect(got).toEqual(course);
        got!.name = 'mutated';
        expect((await courses.get('c1'))!.name).toBe('Test course');
        expect(await courses.get('missing')).toBeNull();
      }));

    it('lists students of one course ordered by id', () =>
      withRepos(async ({ scores }) => {
        await scores.upsertMany([
          student('s2', 'Two'),
          student('s1', 'One'),
          { ...student('s9', 'Other course'), courseId: 'c2' },
        ]);
        expect((await scores.list('c1')).map((d) => d.studentId)).toEqual(['s1', 's2']);
        expect(await scores.get('c1', 's1')).toMatchObject({ label: 'One' });
        expect(await scores.get('c1', 's9')).toBeNull();
      }));

    it('merges a re-import per assignment and keeps the others', () =>
      withRepos(async ({ scores }) => {
        await scores.upsertMany([student('s1', 'One')]);
        await scores.upsertMany([
          { ...student('s1', 'One again'), scores: { 'hw-2': { status: 'excused' } } },
        ]);
        const doc = await scores.get('c1', 's1');
        expect(doc?.label).toBe('One again');
        expect(doc?.scores).toEqual({
          'hw-1': { status: 'graded', earned: 800 },
          'hw-2': { status: 'excused' },
        });
        await scores.upsertMany([{ ...student('s1', 'Three'), scores: {} }]);
        expect(Object.keys((await scores.get('c1', 's1'))!.scores).sort()).toEqual([
          'hw-1',
          'hw-2',
        ]);
        await scores.upsertMany([{ ...student('s7', 'New'), scores: {} }]);
        expect((await scores.get('c1', 's7'))?.scores).toEqual({});
      }));

    it('sets one assignment without touching the others', () =>
      withRepos(async ({ scores }) => {
        await scores.upsertMany([student('s1', 'One')]);
        const updated = await scores.setEntry(
          'c1',
          's1',
          'hw-2',
          { status: 'excused' },
          '2027-03-02T00:00:00.000Z',
        );
        expect(updated?.scores).toEqual({
          'hw-1': { status: 'graded', earned: 800 },
          'hw-2': { status: 'excused' },
        });
        expect(updated?.updatedAt).toBe('2027-03-02T00:00:00.000Z');
        const again = await scores.setEntry(
          'c1',
          's1',
          'hw-1',
          { status: 'graded', earned: 950 },
          '2027-03-03T00:00:00.000Z',
        );
        expect(again?.scores['hw-1']).toEqual({ status: 'graded', earned: 950 });
        expect(again?.scores['hw-2']).toEqual({ status: 'excused' });
      }));

    it('does not create a student on setEntry', () =>
      withRepos(async ({ scores }) => {
        expect(
          await scores.setEntry('c1', 'ghost', 'hw-1', { status: 'missing' }, 'now'),
        ).toBeNull();
        expect(await scores.list('c1')).toEqual([]);
      }));
  });
}
