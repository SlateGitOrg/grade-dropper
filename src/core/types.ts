/** All point amounts are integer hundredths of a point (1850 = 18.50 points). */
export interface Assignment {
  id: string;
  name: string;
  points: number;
  /** ISO 8601 instant the work is due; omitted when the assignment has no deadline. */
  due?: string;
}

export interface Category {
  id: string;
  name: string;
  /** Integer percent of the course grade. */
  weight: number;
  /** Number of scores dropped from this category. */
  drop: number;
  assignments: Assignment[];
}

export interface Cutoff {
  letter: string;
  /** Minimum percent (after rounding to 2 dp) for this letter. */
  min: number;
}

export interface Course {
  id: string;
  name: string;
  categories: Category[];
  cutoffs: Cutoff[];
}

export type ScoreStatus = 'graded' | 'excused' | 'missing';

export interface ScoreEntry {
  status: ScoreStatus;
  /** Raw earned points in hundredths, before any late penalty. Present when graded. */
  earned?: number;
  /** ISO 8601 submission instant; absent means submitted on time. */
  submittedAt?: string;
  /** Per-student extension of the due time, in hours. */
  extensionHours?: number;
}

export interface StudentScores {
  courseId: string;
  studentId: string;
  label: string;
  scores: Record<string, ScoreEntry>;
  updatedAt: string;
}

export const DEFAULT_CUTOFFS: readonly Cutoff[] = [
  { letter: 'A', min: 93 },
  { letter: 'A-', min: 90 },
  { letter: 'B+', min: 87 },
  { letter: 'B', min: 80 },
  { letter: 'C+', min: 77 },
  { letter: 'C', min: 70 },
  { letter: 'D', min: 60 },
  { letter: 'F', min: 0 },
];
