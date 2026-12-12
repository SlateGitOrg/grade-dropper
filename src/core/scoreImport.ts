import { CsvError, parseCsv } from './csv.js';
import type { Course, ScoreEntry } from './types.js';

export interface ImportedStudent {
  studentId: string;
  label: string;
  scores: Record<string, ScoreEntry>;
}

export interface ImportError {
  line: number;
  message: string;
}

export type ImportResult =
  { ok: true; students: ImportedStudent[] } | { ok: false; errors: ImportError[] };

const POINTS = /^(\d+)(?:\.(\d{1,2}))?$/;

/** "18" -> 1800, "18.5" -> 1850; null when the text is not a non-negative decimal of at most 2 dp. */
export function parsePoints(text: string): number | null {
  const m = POINTS.exec(text.trim());
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? '').padEnd(2, '0'));
  const value = whole * 100 + frac;
  return Number.isSafeInteger(value) ? value : null;
}

/** One cell: `EX` excused, blank missing, `points` or `points@ISO-instant` graded. */
export function parseCell(text: string): ScoreEntry | string {
  const t = text.trim();
  if (t === '') return { status: 'missing' };
  if (t.toUpperCase() === 'EX') return { status: 'excused' };
  const [pointsText = '', submitted] = t.split('@', 2);
  const earned = parsePoints(pointsText);
  if (earned === null) return `"${t}" is not a score, EX or blank`;
  if (submitted === undefined) return { status: 'graded', earned };
  if (Number.isNaN(Date.parse(submitted))) return `"${submitted}" is not a valid timestamp`;
  return { status: 'graded', earned, submittedAt: new Date(submitted).toISOString() };
}

/**
 * Parses a score import: header `student,label,<assignment id>...`, one student per row. Collects
 * every row-level error with its line; nothing is imported unless the whole file is valid.
 */
export function parseScoreImport(csv: string, course: Course): ImportResult {
  let records;
  try {
    records = parseCsv(csv);
  } catch (e) {
    if (e instanceof CsvError) return { ok: false, errors: [{ line: e.line, message: e.message }] };
    throw e;
  }
  const header = records[0];
  if (!header) return { ok: false, errors: [{ line: 1, message: 'the file is empty' }] };
  const known = new Set(course.categories.flatMap((c) => c.assignments.map((a) => a.id)));
  const errors: ImportError[] = [];
  if (header.fields[0] !== 'student' || header.fields[1] !== 'label') {
    errors.push({ line: header.line, message: 'header must start with student,label' });
  }
  const columns = header.fields.slice(2);
  const seenColumns = new Set<string>();
  for (const id of columns) {
    if (!known.has(id)) errors.push({ line: header.line, message: `unknown assignment "${id}"` });
    if (seenColumns.has(id))
      errors.push({ line: header.line, message: `duplicate column "${id}"` });
    seenColumns.add(id);
  }
  if (errors.length > 0) return { ok: false, errors };

  const students: ImportedStudent[] = [];
  const seenStudents = new Set<string>();
  for (const row of records.slice(1)) {
    const [studentId = '', label = '', ...cells] = row.fields;
    if (!/^[A-Za-z0-9_-]+$/.test(studentId)) {
      errors.push({ line: row.line, message: `invalid student id "${studentId}"` });
      continue;
    }
    if (seenStudents.has(studentId)) {
      errors.push({ line: row.line, message: `duplicate student "${studentId}"` });
      continue;
    }
    seenStudents.add(studentId);
    const scores: Record<string, ScoreEntry> = {};
    columns.forEach((id, idx) => {
      const parsed = parseCell(cells[idx] ?? '');
      if (typeof parsed === 'string') errors.push({ line: row.line, message: `${id}: ${parsed}` });
      else scores[id] = parsed;
    });
    students.push({ studentId, label, scores });
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, students };
}
