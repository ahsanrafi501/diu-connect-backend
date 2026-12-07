import { z } from 'zod';
import { entityId, pageQuery } from '../shared/validation.js';

const futureDate = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
  .refine((value) => value.getTime() > Date.now(), 'Choose a future expiry date.');

const projectFields = z.strictObject({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(20).max(10_000),
  stage: z.enum(['IDEA', 'PROTOTYPE', 'DEVELOPMENT', 'LAUNCHED']),
  compensationKind: z.enum(['UNPAID', 'PAID', 'EQUITY', 'NEGOTIABLE']),
  expiresAt: futureDate.nullable().optional(),
});

const role = z.strictObject({
  title: z.string().trim().min(2).max(120),
  capacity: z.number().int().min(1).max(100),
  expectedHours: z.number().min(0.5).max(168).multipleOf(0.01),
  skillIds: z.array(entityId).max(30).transform((ids) => [...new Set(ids)]).optional(),
});

export const projectInput = projectFields.extend({ roles: z.array(role).min(1).max(20) });
export const projectPatch = projectFields.partial().refine((value) => Object.keys(value).length > 0);
export const projectQuery = pageQuery.extend({ q: z.string().trim().max(100).default('') });
export type ProjectInput = z.infer<typeof projectInput>;
export type ProjectPatch = z.infer<typeof projectPatch>;
export type ProjectQuery = z.infer<typeof projectQuery>;
