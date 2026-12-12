import type { Course, ScoreEntry, StudentScores } from '../../core/types.js';
import type { CourseRepo, Repos, ScoreRepo } from './types.js';

const clone = <T>(value: T): T => structuredClone(value);

export class MemoryCourseRepo implements CourseRepo {
  private readonly byId = new Map<string, Course>();

  async create(course: Course): Promise<boolean> {
    if (this.byId.has(course.id)) return false;
    this.byId.set(course.id, clone(course));
    return true;
  }

  async get(id: string): Promise<Course | null> {
    const found = this.byId.get(id);
    return found ? clone(found) : null;
  }
}

export class MemoryScoreRepo implements ScoreRepo {
  private readonly docs = new Map<string, StudentScores>();

  private static key(courseId: string, studentId: string): string {
    return `${courseId}\u0000${studentId}`;
  }

  async list(courseId: string): Promise<StudentScores[]> {
    return [...this.docs.values()]
      .filter((d) => d.courseId === courseId)
      .sort((a, b) => (a.studentId < b.studentId ? -1 : a.studentId > b.studentId ? 1 : 0))
      .map(clone);
  }

  async get(courseId: string, studentId: string): Promise<StudentScores | null> {
    const found = this.docs.get(MemoryScoreRepo.key(courseId, studentId));
    return found ? clone(found) : null;
  }

  async upsertMany(docs: readonly StudentScores[]): Promise<void> {
    for (const d of docs) {
      const key = MemoryScoreRepo.key(d.courseId, d.studentId);
      const found = this.docs.get(key);
      this.docs.set(
        key,
        found ? { ...clone(d), scores: { ...found.scores, ...clone(d.scores) } } : clone(d),
      );
    }
  }

  async setEntry(
    courseId: string,
    studentId: string,
    assignmentId: string,
    entry: ScoreEntry,
    updatedAt: string,
  ): Promise<StudentScores | null> {
    const found = this.docs.get(MemoryScoreRepo.key(courseId, studentId));
    if (!found) return null;
    found.scores[assignmentId] = clone(entry);
    found.updatedAt = updatedAt;
    return clone(found);
  }
}

export function createMemoryRepos(): Repos {
  return { courses: new MemoryCourseRepo(), scores: new MemoryScoreRepo() };
}
