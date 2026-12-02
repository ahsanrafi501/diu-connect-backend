import { randomUUID, type KeyObject } from 'node:crypto';
import type { z } from 'zod';
import type { registrationInput } from '../shared/validation.js';
import { hashPassword } from './password.js';
import type { VerificationChallengeStore } from './verification-challenge-store.js';
import { digestVerificationCode, generateVerificationCode } from './verification-code.js';

type RegistrationDependencies = {
  challenges: Pick<VerificationChallengeStore, 'reserveRegistration' | 'create' | 'discard'>;
  verificationKey: KeyObject;
  hasVerifiedAccount: (email: string) => Promise<boolean>;
  sendVerificationCode: (email: string, code: string) => Promise<void>;
};

type RegistrationResult =
  | { status: 'accepted'; registrationId: string }
  | { status: 'cooldown' };

export type Register = (input: z.infer<typeof registrationInput>) => Promise<RegistrationResult>;

export function createRegistrationService(deps: RegistrationDependencies): Register {
  return async ({ email, password }) => {
    if (!(await deps.challenges.reserveRegistration(email))) {
      return { status: 'cooldown' };
    }

    const registrationId = randomUUID();
    if (!(await deps.hasVerifiedAccount(email))) {
      const passwordHash = await hashPassword(password);
      const code = generateVerificationCode();
      const codeDigest = digestVerificationCode(code, registrationId, deps.verificationKey);
      const created = await deps.challenges.create(registrationId, codeDigest, { email, passwordHash });
      if (!created) throw new Error('Could not create a verification challenge.');

      try {
        await deps.sendVerificationCode(email, code);
      } catch (error) {
        await deps.challenges.discard(registrationId);
        throw error;
      }
    }

    return { status: 'accepted', registrationId };
  };
}
