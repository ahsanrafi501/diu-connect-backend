import { z } from 'zod';

export const entityId = z.uuid().toLowerCase();
export const futureDate = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
  .refine((value) => value.getTime() > Date.now(), 'Choose a future date.');
const positiveInteger = z.string().regex(/^[1-9][0-9]*$/).transform(Number);
export const pageQuery = z.strictObject({
  page: positiveInteger.pipe(z.number().int().max(10_000)).default(1),
  limit: positiveInteger.pipe(z.number().int().max(50)).default(20),
});

export const universityEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254))
  .refine(
    (email) => email.split('@')[1] === 'diu.edu.bd',
    'A @diu.edu.bd email address is required',
  );

export const registrationPassword = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .refine(
    (password) => Buffer.byteLength(password, 'utf8') <= 72,
    'Password must be at most 72 UTF-8 bytes',
  );

export const registrationInput = z.strictObject({
  email: universityEmail,
  password: registrationPassword,
});

export const loginInput = z.strictObject({
  email: universityEmail,
  password: z.string().min(1).refine(
    (password) => Buffer.byteLength(password, 'utf8') <= 72,
    'Password must be at most 72 UTF-8 bytes',
  ),
});

export const emailVerificationInput = z.strictObject({
  email: universityEmail,
  registrationId: z.uuidv4().toLowerCase(),
  code: z.string().regex(/^[0-9]{6}$/, 'Enter the six-digit verification code'),
});
