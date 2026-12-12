import { useState, type FormEvent } from 'react';
import type { Course, ScoreEntry } from '../core/types.js';
import type { WireWhatIf } from '../server/wire.js';
import { fetchWhatIf } from './api.js';

export interface WhatIfFormProps {
  courseId: string;
  studentId: string;
  course: Course;
  entries: Record<string, ScoreEntry>;
}

export function WhatIfForm({ courseId, studentId, course, entries }: WhatIfFormProps) {
  const open = course.categories
    .flatMap((c) => c.assignments)
    .filter((a) => {
      const status = entries[a.id]?.status;
      return status === undefined || status === 'missing';
    });
  const [assignment, setAssignment] = useState('');
  const [target, setTarget] = useState(course.cutoffs[0]?.letter ?? '');
  const [answer, setAnswer] = useState<WireWhatIf | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The remembered pick only counts while that assignment is still open (an edit may grade it).
  const chosen = open.some((a) => a.id === assignment) ? assignment : (open[0]?.id ?? '');

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    try {
      setAnswer(await fetchWhatIf(courseId, studentId, chosen, target));
      setError(null);
    } catch (err) {
      setAnswer(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (open.length === 0)
    return <p>Every assignment is graded or excused, so there is nothing to project.</p>;
  return (
    <form onSubmit={(e) => void submit(e)} aria-label="What-if">
      <label>
        Assignment
        <select value={chosen} onChange={(e) => setAssignment(e.target.value)}>
          {open.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Target letter
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          {course.cutoffs.map((c) => (
            <option key={c.letter} value={c.letter}>
              {c.letter} ({c.min}%)
            </option>
          ))}
        </select>
      </label>
      <button type="submit">How many points do I need?</button>
      {answer?.status === 'points' ? (
        <p role="status">
          Score at least {answer.points} points on {answer.assignment} to reach {answer.target}.
        </p>
      ) : null}
      {answer?.status === 'unreachable' ? (
        <p role="status">
          {answer.target} is unreachable: full marks on {answer.assignment} still fall short.
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </form>
  );
}
