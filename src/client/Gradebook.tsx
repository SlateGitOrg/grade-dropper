import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatHundredths } from '../core/rational.js';
import { parsePoints } from '../core/scoreImport.js';
import type { Assignment, ScoreEntry } from '../core/types.js';
import type { WireGrades, WireStudentGrade } from '../server/wire.js';
import { fetchGrades, patchScore } from './api.js';

export interface GradebookProps {
  courseId: string;
  selectedStudentId?: string | undefined;
  onSelectStudent?: (studentId: string) => void;
  /** Called with every fresh copy of the grades, after the first load and after each edit. */
  onData?: (grades: WireGrades) => void;
}

interface Pos {
  row: number;
  col: number;
}

export function cellText(entry: ScoreEntry | undefined): string {
  if (!entry || entry.status === 'missing') return '—';
  if (entry.status === 'excused') return 'EX';
  return formatHundredths(BigInt(entry.earned ?? 0));
}

/** The entry a typed value means: blank is missing, EX is excused, otherwise points. */
export function entryFromInput(text: string, previous: ScoreEntry | undefined): ScoreEntry | null {
  const t = text.trim();
  if (t === '') return { status: 'missing' };
  if (t.toUpperCase() === 'EX') return { status: 'excused' };
  const earned = parsePoints(t);
  if (earned === null) return null;
  const next: ScoreEntry = { status: 'graded', earned };
  if (previous?.submittedAt) next.submittedAt = previous.submittedAt;
  if (previous?.extensionHours) next.extensionHours = previous.extensionHours;
  return next;
}

export function Gradebook({
  courseId,
  selectedStudentId,
  onSelectStudent,
  onData,
}: GradebookProps) {
  const [grades, setGrades] = useState<WireGrades | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<Pos>({ row: 0, col: 0 });
  const [editing, setEditing] = useState<Pos | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const cells = useRef(new Map<string, HTMLTableCellElement>());
  const [reload, setReload] = useState(0);
  const dataCallback = useRef(onData);

  useEffect(() => {
    dataCallback.current = onData;
  });

  useEffect(() => {
    let live = true;
    fetchGrades(courseId)
      .then((fresh) => {
        if (!live) return;
        setGrades(fresh);
        setError(null);
        dataCallback.current?.(fresh);
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
  }, [courseId, reload]);

  const focusCell = (pos: Pos): void => {
    setActive(pos);
    cells.current.get(`${pos.row},${pos.col}`)?.focus();
  };

  if (error) return <p role="alert">Could not load the gradebook: {error}</p>;
  if (!grades) return <p>Loading gradebook...</p>;

  const assignments: Assignment[] = grades.course.categories.flatMap((c) => c.assignments);
  const rows = grades.students;

  const move = (pos: Pos, key: string): boolean => {
    const maxRow = rows.length - 1;
    const maxCol = assignments.length - 1;
    switch (key) {
      case 'ArrowDown':
        focusCell({ row: Math.min(maxRow, pos.row + 1), col: pos.col });
        return true;
      case 'ArrowUp':
        focusCell({ row: Math.max(0, pos.row - 1), col: pos.col });
        return true;
      case 'ArrowRight':
        focusCell({ row: pos.row, col: Math.min(maxCol, pos.col + 1) });
        return true;
      case 'ArrowLeft':
        focusCell({ row: pos.row, col: Math.max(0, pos.col - 1) });
        return true;
      default:
        return false;
    }
  };

  const onCellKey = (e: KeyboardEvent<HTMLTableCellElement>, pos: Pos): void => {
    if (editing) return;
    if (move(pos, e.key)) {
      e.preventDefault();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      setEditError(null);
      setEditing(pos);
    }
  };

  const commit = async (
    pos: Pos,
    student: WireStudentGrade,
    assignmentId: string,
    text: string,
  ) => {
    const entry = entryFromInput(text, student.entries[assignmentId]);
    if (!entry) {
      setEditError('Enter points like 18 or 17.5, EX for excused, or leave blank');
      return;
    }
    try {
      await patchScore(courseId, student.studentId, assignmentId, entry);
      setEditing(null);
      setEditError(null);
      setReload((n) => n + 1);
      queueMicrotask(() => cells.current.get(`${pos.row},${pos.col}`)?.focus());
    } catch (e) {
      setEditError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="gradebook-scroll">
      <table
        role="grid"
        aria-label="Gradebook"
        aria-colcount={assignments.length + 3}
        className="gradebook"
      >
        <thead>
          <tr>
            <th scope="col" aria-colindex={1}>
              Student
            </th>
            {assignments.map((a, c) => (
              <th
                key={a.id}
                scope="col"
                aria-colindex={c + 2}
                title={`${a.name}, ${formatHundredths(BigInt(a.points))} points`}
              >
                {a.id}
              </th>
            ))}
            <th scope="col" aria-colindex={assignments.length + 2}>
              Current
            </th>
            <th scope="col" aria-colindex={assignments.length + 3}>
              Projected
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((student, r) => (
            <tr key={student.studentId} aria-selected={student.studentId === selectedStudentId}>
              <th scope="row" aria-colindex={1}>
                <button
                  type="button"
                  className="link"
                  onClick={() => onSelectStudent?.(student.studentId)}
                >
                  {student.label}
                </button>
              </th>
              {assignments.map((a, c) => {
                const entry = student.entries[a.id];
                const dropped = student.droppedIds.includes(a.id);
                const text = cellText(entry);
                const isEditing = editing?.row === r && editing.col === c;
                const label = `${student.label}, ${a.name}: ${text}${dropped ? ', dropped' : ''}`;
                return (
                  <td
                    key={a.id}
                    role="gridcell"
                    aria-colindex={c + 2}
                    ref={(el) => {
                      if (el) cells.current.set(`${r},${c}`, el);
                      else cells.current.delete(`${r},${c}`);
                    }}
                    tabIndex={active.row === r && active.col === c ? 0 : -1}
                    aria-label={label}
                    className={dropped ? 'dropped' : undefined}
                    onFocus={() => setActive({ row: r, col: c })}
                    onKeyDown={(e) => onCellKey(e, { row: r, col: c })}
                  >
                    {isEditing ? (
                      <input
                        autoFocus
                        aria-label={`Edit ${a.name} for ${student.label}`}
                        defaultValue={entry?.status === 'graded' ? text : ''}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void commit({ row: r, col: c }, student, a.id, e.currentTarget.value);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditing(null);
                            setEditError(null);
                            queueMicrotask(() => cells.current.get(`${r},${c}`)?.focus());
                          }
                          e.stopPropagation();
                        }}
                      />
                    ) : dropped ? (
                      <s>{text}</s>
                    ) : (
                      text
                    )}
                  </td>
                );
              })}
              <td role="gridcell" aria-colindex={assignments.length + 2}>
                {student.current.percent ?? '—'} {student.current.letter ?? ''}
              </td>
              <td role="gridcell" aria-colindex={assignments.length + 3}>
                {student.projected.percent ?? '—'} {student.projected.letter ?? ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editError ? <p role="alert">{editError}</p> : null}
    </div>
  );
}
