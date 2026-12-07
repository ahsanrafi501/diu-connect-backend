import { z } from 'zod';
export const universityEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email()
  .max(254)
  .refine(
    (value) => value.split('@')[1] === 'diu.edu.bd',
    'A @diu.edu.bd email address is required',
  );
export const password = z
  .string()
  .min(12)
  .max(72)
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes');
export const id = z
  .string()
  .uuid()
  .transform((v) => v.toLowerCase());
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
});
export const httpUrl = z
  .string()
  .url()
  .max(2048)
  .refine(
    (v) => ['https:', 'http:'].includes(new URL(v).protocol),
    'Only HTTP(S) URLs are allowed',
  );
export const profilePatchSchema = z
  .object({
    displayName: z.string().trim().min(2).max(100).optional(),
    headline: z.string().trim().max(160).nullable().optional(),
    bio: z.string().trim().max(3000).nullable().optional(),
    availabilityHours: z.number().min(0).max(168).nullable().optional(),
    portfolioUrl: httpUrl.nullable().optional(),
    visibility: z.enum(['MEMBERS', 'CONNECTIONS', 'PRIVATE']).optional(),
    skillIds: z.array(id).max(30).optional(),
    interestIds: z.array(id).max(30).optional(),
    expectedVersion: z.number().int().min(0).optional(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).some((k) => k !== 'expectedVersion'),
    'At least one profile field is required',
  );
export type ProfilePatch = z.infer<typeof profilePatchSchema>;
export function pagination(input: z.infer<typeof pageQuery>) {
  return { skip: (input.page - 1) * input.limit, take: input.limit };
}
