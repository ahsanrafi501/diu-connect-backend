import { z } from 'zod';

const tagIds = z.array(z.uuid().toLowerCase()).max(30)
  .transform((ids) => [...new Set(ids)]).optional();

export const profilePatch = z.strictObject({
  expectedVersion: z.number().int().min(0).max(2_147_483_646),
  displayName: z.string().trim().min(2).max(100).optional(),
  headline: z.string().trim().min(1).max(160).nullable().optional(),
  bio: z.string().trim().min(1).max(3000).nullable().optional(),
  availabilityHours: z.number().min(0).max(168).multipleOf(0.01).nullable().optional(),
  portfolioUrl: z.string().trim().max(2048).pipe(z.httpUrl()).nullable().optional(),
  visibility: z.enum(['MEMBERS', 'CONNECTIONS', 'PRIVATE']).optional(),
  skillIds: tagIds,
  interestIds: tagIds,
}).superRefine(({ expectedVersion, ...fields }, context) => {
  if (expectedVersion === 0 && fields.displayName === undefined) {
    context.addIssue({ code: 'custom', path: ['displayName'], message: 'A display name is required to create a profile.' });
  } else if (Object.values(fields).every((value) => value === undefined)) {
    context.addIssue({ code: 'custom', message: 'Provide at least one profile field to update.' });
  }
});

export type ProfilePatch = z.infer<typeof profilePatch>;

const positiveInteger = z.string().regex(/^[1-9][0-9]*$/).transform(Number);

export const profileSearch = z.strictObject({
  q: z.string().trim().max(100).default(''),
  page: positiveInteger.pipe(z.number().int().max(10_000)).default(1),
  limit: positiveInteger.pipe(z.number().int().max(50)).default(20),
});

export const profileAccountId = z.uuid().toLowerCase();
export type ProfileSearch = z.infer<typeof profileSearch>;
