import express, { type ErrorRequestHandler, type Express, type Request } from 'express';
import { courseGrade, whatIf, WhatIfError } from '../core/grade.js';
import { parseScoreImport } from '../core/scoreImport.js';
import { type Course, DEFAULT_CUTOFFS, type ScoreEntry } from '../core/types.js';
import type { Repos } from './repo/types.js';
import { courseSchema, entrySchema } from './schemas.js';
import {
  explainMode,
  studentGrade,
  type WireExplain,
  type WireGrades,
  type WireWhatIf,
} from './wire.js';

export interface Clock {
  now(): Date;
}

export interface AppDeps {
  repos: Repos;
  clock: Clock;
  /** Directory of the built client; when set it is served for non-API paths. */
  staticDir?: string;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function param(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string') throw new HttpError(400, `missing ${name}`);
  return value;
}

function query(req: Request, name: string): string {
  const value = req.query[name];
  if (typeof value !== 'string' || value === '') throw new HttpError(400, `missing query ${name}`);
  return value;
}

export function createApp({ repos, clock, staticDir }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');

  const loadCourse = async (req: Request): Promise<Course> => {
    const course = await repos.courses.get(param(req, 'id'));
    if (!course) throw new HttpError(404, 'course not found');
    return course;
  };

  const jsonBody = express.json({ limit: '256kb' });

  app.post('/api/courses', jsonBody, async (req, res) => {
    const parsed = courseSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, 'invalid course', { issues: parsed.error.issues });
    }
    const course: Course = {
      ...parsed.data,
      cutoffs: parsed.data.cutoffs ?? DEFAULT_CUTOFFS.map((c) => ({ ...c })),
    };
    if (!(await repos.courses.create(course))) throw new HttpError(409, 'course id already exists');
    res.status(201).json(course);
  });

  app.get('/api/courses/:id', async (req, res) => {
    res.json(await loadCourse(req));
  });

  app.post(
    '/api/courses/:id/scores/import',
    express.text({ type: ['text/csv', 'text/plain'], limit: '2mb' }),
    async (req, res) => {
      const course = await loadCourse(req);
      if (typeof req.body !== 'string') throw new HttpError(415, 'send the CSV as text/csv');
      const result = parseScoreImport(req.body, course);
      if (!result.ok) throw new HttpError(422, 'import rejected', { errors: result.errors });
      const updatedAt = clock.now().toISOString();
      await repos.scores.upsertMany(
        result.students.map((s) => ({ courseId: course.id, updatedAt, ...s })),
      );
      res.json({ imported: result.students.length });
    },
  );

  app.patch('/api/courses/:id/scores/:studentId/:assignmentId', jsonBody, async (req, res) => {
    const course = await loadCourse(req);
    const assignmentId = param(req, 'assignmentId');
    const known = course.categories.some((c) => c.assignments.some((a) => a.id === assignmentId));
    if (!known) throw new HttpError(404, 'assignment not found');
    const parsed = entrySchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'invalid score', { issues: parsed.error.issues });
    const entry: ScoreEntry = parsed.data;
    const doc = await repos.scores.setEntry(
      course.id,
      param(req, 'studentId'),
      assignmentId,
      entry,
      clock.now().toISOString(),
    );
    if (!doc) throw new HttpError(404, 'student not found');
    res.json({ studentId: doc.studentId, assignmentId, entry });
  });

  app.get('/api/courses/:id/grades', async (req, res) => {
    const course = await loadCourse(req);
    const docs = await repos.scores.list(course.id);
    const body: WireGrades = {
      course,
      students: docs.map((d) =>
        studentGrade(
          d,
          courseGrade(course, d.scores, 'current'),
          courseGrade(course, d.scores, 'projected'),
        ),
      ),
    };
    res.json(body);
  });

  app.get('/api/courses/:id/students/:sid/explain', async (req, res) => {
    const course = await loadCourse(req);
    const doc = await repos.scores.get(course.id, param(req, 'sid'));
    if (!doc) throw new HttpError(404, 'student not found');
    const body: WireExplain = {
      studentId: doc.studentId,
      label: doc.label,
      current: explainMode(courseGrade(course, doc.scores, 'current')),
      projected: explainMode(courseGrade(course, doc.scores, 'projected')),
    };
    res.json(body);
  });

  app.get('/api/courses/:id/students/:sid/what-if', async (req, res) => {
    const course = await loadCourse(req);
    const doc = await repos.scores.get(course.id, param(req, 'sid'));
    if (!doc) throw new HttpError(404, 'student not found');
    const assignment = query(req, 'assignment');
    const target = query(req, 'target');
    try {
      const result = whatIf(course, doc.scores, assignment, target);
      const body: WireWhatIf =
        result.kind === 'points'
          ? { status: 'points', assignment, target, points: result.points }
          : { status: 'unreachable', assignment, target };
      res.json(body);
    } catch (e) {
      if (e instanceof WhatIfError) {
        throw new HttpError(e.code === 'unknown-assignment' ? 404 : 400, e.message, {
          code: e.code,
        });
      }
      throw e;
    }
  });

  app.use('/api', (_req, _res) => {
    throw new HttpError(404, 'not found');
  });

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile('index.html', { root: staticDir });
    });
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, ...err.extra });
      return;
    }
    const status = (err as { status?: number }).status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(status).json({ error: 'bad request' });
      return;
    }
    res.status(500).json({ error: 'internal error' });
  };
  app.use(onError);
  return app;
}
