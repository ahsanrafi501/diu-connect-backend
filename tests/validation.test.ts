import { describe, expect, it } from 'vitest';
import { universityEmail, password, profilePatchSchema } from '../src/shared/validation.js';
describe('university identity and profile input boundaries', () => {
  it.each([
    'member@diu.edu.bd.evil',
    'member@sub.diu.edu.bd',
    'member@gmail.com',
    'member@dіu.edu.bd',
    'Name <member@diu.edu.bd>',
  ])('rejects %s', (input) => expect(universityEmail.safeParse(input).success).toBe(false));
  it('normalizes exact-domain university addresses', () =>
    expect(universityEmail.parse(' Member@DIU.EDU.BD ')).toBe('member@diu.edu.bd'));
  it('does not permit bcrypt byte truncation', () =>
    expect(password.safeParse('😀'.repeat(20)).success).toBe(false));
  it('rejects identity and authority changes in a profile patch', () =>
    expect(
      profilePatchSchema.safeParse({ displayName: 'Member', isVerified: true, role: 'ADMIN' })
        .success,
    ).toBe(false));
});
