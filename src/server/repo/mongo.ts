import { type Collection, type Db, MongoClient } from 'mongodb';
import type { Course, ScoreEntry, StudentScores } from '../../core/types.js';
import type { CourseRepo, Repos, ScoreRepo } from './types.js';

type CourseDoc = Course & { _id: string };
type ScoreDoc = StudentScores & { _id: string };

const scoreKey = (courseId: string, studentId: string): string => `${courseId}/${studentId}`;

function stripId<T extends { _id: string }>(doc: T): Omit<T, '_id'> {
  const { _id: _ignored, ...rest } = doc;
  void _ignored;
  return rest;
}

export class MongoCourseRepo implements CourseRepo {
  constructor(private readonly col: Collection<CourseDoc>) {}

  async create(course: Course): Promise<boolean> {
    const res = await this.col.updateOne(
      { _id: course.id },
      { $setOnInsert: { ...course, _id: course.id } },
      { upsert: true },
    );
    return res.upsertedCount === 1;
  }

  async get(id: string): Promise<Course | null> {
    const doc = await this.col.findOne({ _id: id });
    return doc ? (stripId(doc) as Course) : null;
  }
}

export class MongoScoreRepo implements ScoreRepo {
  constructor(private readonly col: Collection<ScoreDoc>) {}

  async list(courseId: string): Promise<StudentScores[]> {
    const docs = await this.col.find({ courseId }).sort({ studentId: 1 }).toArray();
    return docs.map((d) => stripId(d) as StudentScores);
  }

  async get(courseId: string, studentId: string): Promise<StudentScores | null> {
    const doc = await this.col.findOne({ _id: scoreKey(courseId, studentId) });
    return doc ? (stripId(doc) as StudentScores) : null;
  }

  async upsertMany(docs: readonly StudentScores[]): Promise<void> {
    if (docs.length === 0) return;
    await this.col.bulkWrite(
      docs.map((d) => {
        const paths = Object.entries(d.scores).map(([id, entry]) => [`scores.${id}`, entry]);
        return {
          updateOne: {
            filter: { _id: scoreKey(d.courseId, d.studentId) },
            update: {
              $set: {
                courseId: d.courseId,
                studentId: d.studentId,
                label: d.label,
                updatedAt: d.updatedAt,
                ...Object.fromEntries(paths),
              },
              ...(paths.length === 0 ? { $setOnInsert: { scores: {} } } : {}),
            },
            upsert: true,
          },
        };
      }),
    );
  }

  async setEntry(
    courseId: string,
    studentId: string,
    assignmentId: string,
    entry: ScoreEntry,
    updatedAt: string,
  ): Promise<StudentScores | null> {
    const doc = await this.col.findOneAndUpdate(
      { _id: scoreKey(courseId, studentId) },
      { $set: { [`scores.${assignmentId}`]: entry, updatedAt } },
      { returnDocument: 'after' },
    );
    return doc ? (stripId(doc) as StudentScores) : null;
  }
}

export interface MongoRepos extends Repos {
  close(): Promise<void>;
}

/** Connects, creates the indexes the queries rely on and returns both repositories. */
export async function createMongoRepos(url: string, dbName = 'grade_dropper'): Promise<MongoRepos> {
  const client = new MongoClient(url);
  await client.connect();
  const db: Db = client.db(dbName);
  const scores = db.collection<ScoreDoc>('scores');
  await scores.createIndex({ courseId: 1, studentId: 1 });
  return {
    courses: new MongoCourseRepo(db.collection<CourseDoc>('courses')),
    scores: new MongoScoreRepo(scores),
    close: () => client.close(),
  };
}

/** For contract tests: repositories on throwaway collections of an existing database. */
export async function createMongoReposForTest(
  url: string,
  suffix: string,
): Promise<MongoRepos & { drop(): Promise<void> }> {
  const client = new MongoClient(url);
  await client.connect();
  const db = client.db('grade_dropper_test');
  const courses = db.collection<CourseDoc>(`courses_${suffix}`);
  const scores = db.collection<ScoreDoc>(`scores_${suffix}`);
  return {
    courses: new MongoCourseRepo(courses),
    scores: new MongoScoreRepo(scores),
    close: () => client.close(),
    drop: async () => {
      await courses.drop().catch(() => undefined);
      await scores.drop().catch(() => undefined);
    },
  };
}
