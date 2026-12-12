import {
  DEFAULT_CUTOFFS,
  type Course,
  type ScoreEntry,
  type StudentScores,
} from '../core/types.js';

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FIXTURE_SEED = 13;
export const STUDENT_COUNT = 120;
export const LATE_RATE = 0.08;
export const EXCUSED_RATE = 0.03;
export const MISSING_RATE = 0.02;
export const FIXTURE_NOW = '2027-04-30T12:00:00.000Z';

const HW_POINTS = [10, 20, 50, 10, 20, 10, 50, 20, 10, 20];
const QUIZ_POINTS = [10, 25, 10, 25, 10, 10];
const DAY = 86_400_000;
const TERM_START = Date.parse('2027-01-18T23:59:00Z');

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function build(): Course {
  const hw = HW_POINTS.map((p, i) => ({
    id: `hw-${String(i + 1).padStart(2, '0')}`,
    name: `Homework ${i + 1}`,
    points: p * 100,
    due: iso(TERM_START + i * 7 * DAY),
  }));
  const quizzes = QUIZ_POINTS.map((p, i) => ({
    id: `quiz-${i + 1}`,
    name: `Quiz ${i + 1}`,
    points: p * 100,
    due: iso(TERM_START + (i * 14 + 3) * DAY),
  }));
  const labs = [1, 2, 3, 4, 5, 6].map((n) => ({
    id: `lab-${n}`,
    name: `Lab ${n}`,
    points: 2000,
    due: iso(TERM_START + (n * 10 + 1) * DAY),
  }));
  return {
    id: 'demo-101',
    name: 'Introductory Statistics (synthetic)',
    cutoffs: DEFAULT_CUTOFFS.map((c) => ({ ...c })),
    categories: [
      { id: 'homework', name: 'Homework', weight: 30, drop: 2, assignments: hw },
      { id: 'quizzes', name: 'Quizzes', weight: 20, drop: 1, assignments: quizzes },
      { id: 'labs', name: 'Labs', weight: 20, drop: 0, assignments: labs },
      {
        id: 'exams',
        name: 'Exams',
        weight: 30,
        drop: 0,
        assignments: [
          { id: 'midterm', name: 'Midterm', points: 10000, due: iso(TERM_START + 45 * DAY) },
          { id: 'final', name: 'Final', points: 10000, due: iso(TERM_START + 100 * DAY) },
        ],
      },
    ],
  };
}

export const SECTIONS = ['A', 'B', 'C', 'D'];

/** Students whose homework is shaped so lowest-percentage dropping picks the wrong scores. */
export function plantedStudentIndexes(): number[] {
  const out: number[] = [];
  for (let i = 3; i < STUDENT_COUNT; i += 8) out.push(i);
  return out;
}

export interface Fixture {
  course: Course;
  students: StudentScores[];
  planted: string[];
}

export function studentId(index: number): string {
  return `s${String(index + 1).padStart(3, '0')}`;
}

/**
 * Synthetic course: 120 students with an ability level, noisy scores, 8% late submissions, 3%
 * excused, 2% missing. Fifteen planted students have a 50-point homework at 80%, a 10-point
 * homework at 20% and another 10-point homework at 70%, with everything else at 90% or better, so
 * dropping the two lowest percentages keeps the 50-point score and loses ratio.
 */
export function generateFixture(seed = FIXTURE_SEED): Fixture {
  const rand = mulberry32(seed);
  const course = build();
  const assignments = course.categories.flatMap((c) => c.assignments);
  const planted = new Set(plantedStudentIndexes());
  const students: StudentScores[] = [];
  const plantedIds: string[] = [];

  for (let s = 0; s < STUDENT_COUNT; s++) {
    const ability = 0.55 + 0.4 * ((rand() + rand() + rand()) / 3);
    const scores: Record<string, ScoreEntry> = {};
    for (const a of assignments) {
      const roll = rand();
      const noise = (rand() - 0.5) * 0.24;
      const fraction = Math.min(1, Math.max(0, ability + noise));
      const earned = Math.round((fraction * a.points) / 100) * 100;
      if (roll < MISSING_RATE) {
        scores[a.id] = { status: 'missing' };
      } else if (roll < MISSING_RATE + EXCUSED_RATE) {
        scores[a.id] = { status: 'excused' };
      } else if (roll < MISSING_RATE + EXCUSED_RATE + LATE_RATE && a.due) {
        const hoursLate = 1 + Math.floor(rand() * 96);
        scores[a.id] = {
          status: 'graded',
          earned,
          submittedAt: iso(Date.parse(a.due) + hoursLate * 3_600_000),
        };
      } else {
        scores[a.id] = { status: 'graded', earned };
      }
    }
    if (planted.has(s)) {
      const homework = course.categories[0]?.assignments ?? [];
      for (const a of homework) {
        const fraction = 0.9 + rand() * 0.1;
        scores[a.id] = { status: 'graded', earned: Math.round((fraction * a.points) / 100) * 100 };
      }
      const set = (id: string, percent: number): void => {
        const a = homework.find((h) => h.id === id);
        if (a) scores[id] = { status: 'graded', earned: Math.round((a.points * percent) / 100) };
      };
      set('hw-03', 80);
      set('hw-04', 20);
      set('hw-01', 70);
      plantedIds.push(studentId(s));
    }
    students.push({
      courseId: course.id,
      studentId: studentId(s),
      label: `Student ${String(s + 1).padStart(3, '0')}, Section ${SECTIONS[s % SECTIONS.length]}`,
      scores,
      updatedAt: FIXTURE_NOW,
    });
  }
  return { course, students, planted: plantedIds };
}
