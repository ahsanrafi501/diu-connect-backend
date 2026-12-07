import { z } from 'zod';
import { pageQuery } from '../shared/validation.js';

const tagIds = z.array(z.uuid().toLowerCase()).max(30)
  .transform((ids) => [...new Set(ids)]).optional();

export const editableProfile = z.strictObject({
  displayName: z.string().trim().min(2).max(100).optional(),
  headline: z.string().trim().min(1).max(160).nullable().optional(),
  bio: z.string().trim().min(1).max(3000).nullable().optional(),
  availabilityHours: z.number().min(0).max(168).multipleOf(0.01).nullable().optional(),
  portfolioUrl: z.string().trim().max(2048).pipe(z.httpUrl()).nullable().optional(),
  visibility: z.enum(['MEMBERS', 'CONNECTIONS', 'PRIVATE']).optional(),
  skillIds: tagIds,
  interestIds: tagIds,
});

export const profilePatch = editableProfile.extend({
  expectedVersion: z.number().int().min(0).max(2_147_483_646),
}).superRefine(({ expectedVersion, ...fields }, context) => {
  if (expectedVersion === 0 && fields.displayName === undefined) {
    context.addIssue({ code: 'custom', path: ['displayName'], message: 'A display name is required to create a profile.' });
  } else if (Object.values(fields).every((value) => value === undefined)) {
    context.addIssue({ code: 'custom', message: 'Provide at least one profile field to update.' });
  }
});

export type ProfilePatch = z.infer<typeof profilePatch>;

export const profileSearch = pageQuery.extend({
  q: z.string().trim().max(100).default(''),
});

export type ProfileSearch = z.infer<typeof profileSearch>;
