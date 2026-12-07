import { z } from 'zod';
import { id, httpUrl } from '../shared/validation.js';
const futureDate = z.iso
  .datetime()
  .refine((v) => new Date(v) > new Date(), 'Date must be in the future');
export const affiliationSchema = z
  .object({
    departmentId: id,
    kind: z.enum(['STUDENT', 'ALUMNUS', 'FACULTY']),
    institutionalIdentifier: z.string().trim().min(2).max(100).optional(),
    startYear: z
      .number()
      .int()
      .min(1970)
      .max(new Date().getFullYear() + 1),
    endYear: z
      .number()
      .int()
      .min(1970)
      .max(new Date().getFullYear() + 10)
      .optional(),
    evidenceRef: z.string().trim().max(2048).optional(),
  })
  .strict();
export const projectSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().min(20).max(10000),
    stage: z.enum(['IDEA', 'PROTOTYPE', 'DEVELOPMENT', 'LAUNCHED']),
    compensationKind: z.enum(['UNPAID', 'PAID', 'EQUITY', 'NEGOTIABLE']),
    expiresAt: futureDate.optional(),
    roles: z
      .array(
        z
          .object({
            title: z.string().trim().min(2).max(120),
            capacity: z.number().int().min(1).max(100),
            expectedHours: z.number().min(0.5).max(168),
            skillIds: z.array(id).max(30).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();
export const opportunitySchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().min(20).max(10000),
    type: z.enum(['INTERNSHIP', 'JOB', 'SCHOLARSHIP', 'EVENT', 'RESEARCH', 'OTHER']),
    eligibility: z.string().trim().min(3).max(3000),
    deadline: futureDate.optional(),
    applicationUrl: httpUrl.optional(),
    locationMode: z.enum(['REMOTE', 'ONSITE', 'HYBRID']),
    skillIds: z.array(id).max(30).optional(),
  })
  .strict();
export const reportSchema = z
  .object({
    targetAccountId: id.optional(),
    targetProjectId: id.optional(),
    targetOpportunityId: id.optional(),
    targetMessageId: id.optional(),
    reason: z.string().trim().min(10).max(3000),
  })
  .strict()
  .refine(
    (x) => Object.entries(x).filter(([k, v]) => k.startsWith('target') && v).length === 1,
    'Exactly one report target is required',
  );

export const projectPatchSchema = projectSchema
  .omit({ roles: true })
  .partial()
  .extend({ expiresAt: futureDate.nullable().optional() })
  .strict()
  .refine(
    (value) => Object.values(value).some((v) => v !== undefined),
    'At least one project field is required',
  );
export const opportunityPatchSchema = opportunitySchema
  .omit({ skillIds: true })
  .partial()
  .extend({
    deadline: futureDate.nullable().optional(),
    applicationUrl: httpUrl.nullable().optional(),
  })
  .strict()
  .refine(
    (value) => Object.values(value).some((v) => v !== undefined),
    'At least one opportunity field is required',
  );
