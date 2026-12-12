import { type CategoryResult, type CourseGrade, ratioGap } from '../core/grade.js';
import { type Rat, mul, rat, toFixed2 } from '../core/rational.js';
import type { Course, ScoreEntry, StudentScores } from '../core/types.js';

/** JSON shapes shared by the server and the React client. Percents are fixed 2 dp strings. */

export interface WireCategoryGrade {
  id: string;
  name: string;
  weight: number;
  kept: readonly string[];
  dropped: readonly string[];
  percent: string | null;
}

export interface WireGradeSummary {
  percent: string | null;
  letter: string | null;
}

export interface WireStudentGrade {
  studentId: string;
  label: string;
  entries: Record<string, ScoreEntry>;
  /** Assignment ids dropped in the current grade, across all categories. */
  droppedIds: string[];
  categories: WireCategoryGrade[];
  current: WireGradeSummary;
  projected: WireGradeSummary;
}

export interface WireGrades {
  course: Course;
  students: WireStudentGrade[];
}

export interface WireItem {
  id: string;
  name: string;
  earned: string;
  possible: string;
  daysLate: number;
  penaltyPercent: number;
  assumedZero: boolean;
  dropped: boolean;
}

export interface WireExplainCategory {
  id: string;
  name: string;
  weight: number;
  configuredDrop: number;
  effectiveDrop: number;
  percent: string | null;
  items: WireItem[];
  excused: string[];
  greedy: { percent: string | null; dropped: readonly string[] };
  /** Optimal minus greedy, in percentage points. */
  gap: string;
}

export interface WireExplainMode extends WireGradeSummary {
  categories: WireExplainCategory[];
}

export interface WireExplain {
  studentId: string;
  label: string;
  current: WireExplainMode;
  projected: WireExplainMode;
}

export type WireWhatIf =
  | { status: 'points'; assignment: string; target: string; points: number }
  | { status: 'unreachable'; assignment: string; target: string };

const pct = (ratio: Rat | null): string | null =>
  ratio === null ? null : toFixed2(mul(ratio, rat(100)));

export function summary(grade: CourseGrade): WireGradeSummary {
  return {
    percent: grade.percent === null ? null : toFixed2(grade.percent),
    letter: grade.letter,
  };
}

export function studentGrade(
  doc: StudentScores,
  current: CourseGrade,
  projected: CourseGrade,
): WireStudentGrade {
  return {
    studentId: doc.studentId,
    label: doc.label,
    entries: doc.scores,
    droppedIds: current.categories.flatMap((c) => c.optimal.dropped),
    categories: current.categories.map((c) => ({
      id: c.id,
      name: c.name,
      weight: c.weight,
      kept: c.optimal.kept,
      dropped: c.optimal.dropped,
      percent: pct(c.optimal.ratio),
    })),
    current: summary(current),
    projected: summary(projected),
  };
}

function explainCategory(c: CategoryResult): WireExplainCategory {
  const dropped = new Set(c.optimal.dropped);
  return {
    id: c.id,
    name: c.name,
    weight: c.weight,
    configuredDrop: c.configuredDrop,
    effectiveDrop: c.effectiveDrop,
    percent: pct(c.optimal.ratio),
    items: c.items.map((i) => ({
      id: i.id,
      name: i.name,
      earned: toFixed2(i.earned),
      possible: toFixed2(i.possible),
      daysLate: i.daysLate,
      penaltyPercent: i.penaltyPercent,
      assumedZero: i.assumedZero,
      dropped: dropped.has(i.id),
    })),
    excused: c.excused,
    greedy: { percent: pct(c.greedy.ratio), dropped: c.greedy.dropped },
    gap: toFixed2(ratioGap(c.optimal.ratio, c.greedy.ratio)),
  };
}

export function explainMode(grade: CourseGrade): WireExplainMode {
  return { ...summary(grade), categories: grade.categories.map(explainCategory) };
}
