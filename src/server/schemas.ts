import { z } from 'zod';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'use letters, digits, - and _');
const hundredths = z.number().int().nonnegative().max(100_000_000);

export const assignmentSchema = z.object({
  id,
  name: z.string().min(1).max(120),
  points: hundredths.refine((n) => n > 0, 'points must be positive'),
  due: z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)), 'due must be an ISO 8601 timestamp')
    .optional(),
});

export const categorySchema = z.object({
  id,
  name: z.string().min(1).max(120),
  weight: z.number().int().min(1).max(100),
  drop: z.number().int().min(0).max(50),
  assignments: z.array(assignmentSchema).min(1),
});

export const courseSchema = z
  .object({
    id,
    name: z.string().min(1).max(160),
    categories: z.array(categorySchema).min(1),
    cutoffs: z
      .array(z.object({ letter: z.string().min(1).max(3), min: z.number().min(0).max(100) }))
      .min(1)
      .optional(),
  })
  .superRefine((course, ctx) => {
    const total = course.categories.reduce((s, c) => s + c.weight, 0);
    if (total !== 100) {
      ctx.addIssue({ code: 'custom', message: `category weights sum to ${total}, expected 100` });
    }
    const ids = course.categories.flatMap((c) => c.assignments.map((a) => a.id));
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', message: 'assignment ids must be unique across the course' });
    }
  });

export const entrySchema = z
  .object({
    status: z.enum(['graded', 'excused', 'missing']),
    earned: hundredths.optional(),
    submittedAt: z
      .string()
      .refine((s) => !Number.isNaN(Date.parse(s)), 'submittedAt must be an ISO 8601 timestamp')
      .optional(),
    extensionHours: z
      .number()
      .min(0)
      .max(24 * 365)
      .optional(),
  })
  .superRefine((e, ctx) => {
    if (e.status === 'graded' && e.earned === undefined) {
      ctx.addIssue({ code: 'custom', message: 'a graded entry needs earned points' });
    }
    if (e.status !== 'graded' && e.earned !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'only a graded entry has earned points' });
    }
  });
