import { z } from 'zod';
import { entityId, futureDate, pageQuery } from '../shared/validation.js';

const fields = z.strictObject({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(20).max(10000),
  type: z.enum(['INTERNSHIP', 'JOB', 'SCHOLARSHIP', 'EVENT', 'RESEARCH', 'OTHER']),
  eligibility: z.string().trim().min(3).max(3000),
  deadline: futureDate.nullable().optional(),
  applicationUrl: z.string().trim().max(2048).pipe(z.httpUrl()).nullable().optional(),
  locationMode: z.enum(['REMOTE', 'ONSITE', 'HYBRID']),
});

export const opportunityInput = fields.extend({
  skillIds: z.array(entityId).max(30).transform((ids) => [...new Set(ids)]).optional(),
});
export const opportunityPatch = fields.partial().refine((value) => Object.keys(value).length > 0);
export const opportunityQuery = pageQuery.extend({ q: z.string().trim().max(100).default('') });
export type OpportunityInput = z.infer<typeof opportunityInput>;
export type OpportunityPatch = z.infer<typeof opportunityPatch>;
export type OpportunityQuery = z.infer<typeof opportunityQuery>;
