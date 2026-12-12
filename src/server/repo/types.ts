import type { Course, ScoreEntry, StudentScores } from '../../core/types.js';

export interface CourseRepo {
  /** Stores a new course. Returns false when the id is already taken. */
  create(course: Course): Promise<boolean>;
  get(id: string): Promise<Course | null>;
}

export interface ScoreRepo {
  /** All students of a course, ordered by studentId. */
  list(courseId: string): Promise<StudentScores[]>;
  get(courseId: string, studentId: string): Promise<StudentScores | null>;
  /**
   * Inserts students or merges into existing ones (used by the CSV import): the label and
   * updatedAt are replaced and each assignment in `scores` is set, while assignments the
   * document does not mention keep their entries.
   */
  upsertMany(docs: readonly StudentScores[]): Promise<void>;
  /**
   * Sets one assignment's entry on an existing student with a single-path update. Returns the
   * updated document, or null when the student does not exist.
   */
  setEntry(
    courseId: string,
    studentId: string,
    assignmentId: string,
    entry: ScoreEntry,
    updatedAt: string,
  ): Promise<StudentScores | null>;
}

export interface Repos {
  courses: CourseRepo;
  scores: ScoreRepo;
}
