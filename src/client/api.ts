import type { ScoreEntry } from '../core/types.js';
import type { WireExplain, WireGrades, WireWhatIf } from '../server/wire.js';

async function readJson<T>(res: Response): Promise<T> {
  const body: unknown = await res.json();
  if (!res.ok) {
    const message = (body as { error?: string }).error ?? `request failed (${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

const base = (courseId: string): string => `/api/courses/${encodeURIComponent(courseId)}`;

export async function fetchGrades(courseId: string): Promise<WireGrades> {
  return readJson<WireGrades>(await fetch(`${base(courseId)}/grades`));
}

export async function fetchExplain(courseId: string, studentId: string): Promise<WireExplain> {
  return readJson<WireExplain>(
    await fetch(`${base(courseId)}/students/${encodeURIComponent(studentId)}/explain`),
  );
}

export async function fetchWhatIf(
  courseId: string,
  studentId: string,
  assignment: string,
  target: string,
): Promise<WireWhatIf> {
  const q = new URLSearchParams({ assignment, target });
  return readJson<WireWhatIf>(
    await fetch(`${base(courseId)}/students/${encodeURIComponent(studentId)}/what-if?${q}`),
  );
}

export async function patchScore(
  courseId: string,
  studentId: string,
  assignmentId: string,
  entry: ScoreEntry,
): Promise<void> {
  await readJson<unknown>(
    await fetch(
      `${base(courseId)}/scores/${encodeURIComponent(studentId)}/${encodeURIComponent(assignmentId)}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(entry),
      },
    ),
  );
}
