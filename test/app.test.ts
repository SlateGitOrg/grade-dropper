import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { createMemoryRepos } from '../src/server/repo/memory.js';

const clock = { now: () => new Date('2027-03-01T12:00:00.000Z') };

const courseBody = {
  id: 'stats-101',
  name: 'Statistics',
  categories: [
    {
      id: 'hw',
      name: 'Homework',
      weight: 50,
      drop: 1,
      assignments: [
        { id: 'hw-1', name: 'HW 1', points: 1000, due: '2027-02-10T23:59:00Z' },
        { id: 'hw-2', name: 'HW 2', points: 10000 },
        { id: 'hw-3', name: 'HW 3', points: 5000 },
      ],
    },
    {
      id: 'exam',
      name: 'Exams',
      weight: 50,
      drop: 0,
      assignments: [{ id: 'final', name: 'Final', points: 10000 }],
    },
  ],
};

const csv = [
  'student,label,hw-1,hw-2,hw-3,final',
  's001,"Student 001, Section A",2,30,40,',
  's002,"Student 002, Section B",10,100,50,EX',
  's003,Late one,9@2027-02-12T10:00:00Z,EX,45,',
  '',
].join('\n');

let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  app = createApp({ repos: createMemoryRepos(), clock });
  await request(app).post('/api/courses').send(courseBody).expect(201);
});

const importCsv = (text = csv) =>
  request(app)
    .post('/api/courses/stats-101/scores/import')
    .set('content-type', 'text/csv')
    .send(text);

describe('courses', () => {
  it('stores a course with default cutoffs and rejects a duplicate id', async () => {
    const got = await request(app).get('/api/courses/stats-101').expect(200);
    expect(got.body.cutoffs.map((c: { letter: string }) => c.letter)).toContain('A-');
    const dup = await request(app).post('/api/courses').send(courseBody);
    expect(dup.status).toBe(409);
  });

  it('rejects weights that do not sum to 100 and duplicate assignment ids', async () => {
    const badWeights = {
      ...courseBody,
      id: 'x',
      categories: [{ ...courseBody.categories[0]!, weight: 60 }, courseBody.categories[1]!],
    };
    const res = await request(app).post('/api/courses').send(badWeights);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.issues)).toContain('sum to 110');
    const dupIds = {
      ...courseBody,
      id: 'y',
      categories: [
        courseBody.categories[0]!,
        { ...courseBody.categories[1]!, assignments: [{ id: 'hw-1', name: 'dup', points: 100 }] },
      ],
    };
    expect((await request(app).post('/api/courses').send(dupIds)).status).toBe(400);
  });

  it('answers 404 for an unknown course', async () => {
    expect((await request(app).get('/api/courses/nope/grades')).status).toBe(404);
  });
});

describe('score import', () => {
  it('imports students and reports the count', async () => {
    const res = await importCsv().expect(200);
    expect(res.body).toEqual({ imported: 3 });
  });

  it('returns 422 with the line of an unterminated quote', async () => {
    const lines = [
      'student,label,hw-1,hw-2,hw-3,final',
      's1,A,1,1,1,1',
      's2,B,1,1,1,1',
      's3,C,1,1,1,1',
      's4,D,1,1,1,1',
      's5,E,1,1,1,1',
      's6,"F,1,1,1,1',
      's7,G,1,1,1,1',
    ];
    const res = await importCsv(lines.join('\n'));
    expect(res.status).toBe(422);
    expect(res.body.errors[0]).toMatchObject({ line: 7 });
    expect((await request(app).get('/api/courses/stats-101/grades')).body.students).toEqual([]);
  });

  it('returns 422 listing every bad row', async () => {
    const res = await importCsv(
      'student,label,hw-1,hw-2,hw-3,final\ns1,A,x,1,1,1\ns2,B,1,1,1,-4\n',
    );
    expect(res.status).toBe(422);
    expect(res.body.errors.map((e: { line: number }) => e.line)).toEqual([2, 3]);
  });
});

describe('re-importing a subset of columns', () => {
  it('updates only the listed assignments and keeps other scores and edits', async () => {
    await importCsv().expect(200);
    await request(app)
      .patch('/api/courses/stats-101/scores/s001/hw-3')
      .send({ status: 'excused' })
      .expect(200);
    await importCsv('student,label,hw-1\ns001,Renamed,5\n').expect(200);
    const { body } = await request(app).get('/api/courses/stats-101/grades').expect(200);
    const s1 = body.students.find((s: { studentId: string }) => s.studentId === 's001');
    expect(s1.label).toBe('Renamed');
    const explain = await request(app)
      .get('/api/courses/stats-101/students/s001/explain')
      .expect(200);
    const text = JSON.stringify(explain.body);
    expect(text).toContain('hw-2');
    expect(text).toContain('hw-3');
    expect(body.students).toHaveLength(3);
  });
});

describe('grades, explanations and what-if', () => {
  beforeEach(async () => {
    await importCsv().expect(200);
  });

  it('serves grades with the dropped assignments and exact letters', async () => {
    const { body } = await request(app).get('/api/courses/stats-101/grades').expect(200);
    const s1 = body.students.find((s: { studentId: string }) => s.studentId === 's001');
    expect(s1.droppedIds).toEqual(['hw-2']);
    expect(s1.categories[0]).toMatchObject({ id: 'hw', kept: ['hw-1', 'hw-3'], percent: '70.00' });
    expect(s1.current).toEqual({ percent: '70.00', letter: 'C' });
    expect(s1.projected).toEqual({ percent: '35.00', letter: 'F' });
    const s3 = body.students.find((s: { studentId: string }) => s.studentId === 's003');
    expect(s3.categories[0]).toMatchObject({ kept: ['hw-3'], percent: '90.00' });
  });

  it('explains a category with the greedy alternative', async () => {
    const { body } = await request(app)
      .get('/api/courses/stats-101/students/s001/explain')
      .expect(200);
    const hw = body.current.categories[0];
    expect(hw.percent).toBe('70.00');
    expect(hw.greedy).toEqual({ percent: '46.67', dropped: ['hw-1'] });
    expect(hw.gap).toBe('23.33');
    expect(hw.items.find((i: { id: string }) => i.id === 'hw-2').dropped).toBe(true);
    expect(body.projected.categories[1].items[0].assumedZero).toBe(true);
  });

  it('shows the late penalty for a late submission', async () => {
    const { body } = await request(app)
      .get('/api/courses/stats-101/students/s003/explain')
      .expect(200);
    const hw1 = body.current.categories[0].items.find((i: { id: string }) => i.id === 'hw-1');
    expect(hw1).toMatchObject({ earned: '7.20', daysLate: 2, penaltyPercent: 20 });
    expect(body.current.categories[0].excused).toEqual(['hw-2']);
  });

  it('answers what-if for the ungraded final', async () => {
    const need = await request(app)
      .get('/api/courses/stats-101/students/s001/what-if?assignment=final&target=B')
      .expect(200);
    expect(need.body).toEqual({ status: 'points', assignment: 'final', target: 'B', points: 90 });
    const out = await request(app)
      .get('/api/courses/stats-101/students/s001/what-if?assignment=final&target=A')
      .expect(200);
    expect(out.body).toEqual({ status: 'unreachable', assignment: 'final', target: 'A' });
  });

  it('rejects bad what-if requests', async () => {
    const base = '/api/courses/stats-101/students/s001/what-if';
    expect((await request(app).get(`${base}?assignment=hw-1&target=B`)).status).toBe(400);
    expect((await request(app).get(`${base}?assignment=zzz&target=B`)).status).toBe(404);
    expect((await request(app).get(`${base}?assignment=final&target=Q`)).status).toBe(400);
    expect((await request(app).get(`${base}?target=B`)).status).toBe(400);
    expect(
      (
        await request(app).get(
          '/api/courses/stats-101/students/ghost/what-if?assignment=final&target=B',
        )
      ).status,
    ).toBe(404);
  });
});

describe('editing a score', () => {
  beforeEach(async () => {
    await importCsv().expect(200);
  });

  it('patches one cell and the grade follows', async () => {
    const res = await request(app)
      .patch('/api/courses/stats-101/scores/s001/final')
      .send({ status: 'graded', earned: 8800 })
      .expect(200);
    expect(res.body).toEqual({
      studentId: 's001',
      assignmentId: 'final',
      entry: { status: 'graded', earned: 8800 },
    });
    const { body } = await request(app).get('/api/courses/stats-101/grades');
    expect(body.students[0].current.percent).toBe('79.00');
    expect(body.students[0].current.letter).toBe('C+');
  });

  it('validates the body, the assignment and the student', async () => {
    const url = '/api/courses/stats-101/scores/s001/final';
    expect((await request(app).patch(url).send({ status: 'graded' })).status).toBe(400);
    expect((await request(app).patch(url).send({ status: 'excused', earned: 5 })).status).toBe(400);
    expect(
      (await request(app).patch(url).set('content-type', 'application/json').send('{bad')).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch('/api/courses/stats-101/scores/s001/nope')
          .send({ status: 'missing' })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch('/api/courses/stats-101/scores/ghost/final')
          .send({ status: 'missing' })
      ).status,
    ).toBe(404);
  });

  it('answers unknown API paths with a JSON 404', async () => {
    const res = await request(app).get('/api/nothing');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not found' });
  });
});
