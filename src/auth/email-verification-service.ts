import type { KeyObject } from 'node:crypto';
import type { z } from 'zod';
import type { emailVerificationInput } from '../shared/validation.js';
import type { AccountRepository } from './account-repository.js';
import type { VerificationChallengeStore } from './verification-challenge-store.js';
import { digestVerificationCode } from './verification-code.js';

type VerificationDependencies = {
  challenges: Pick<VerificationChallengeStore, 'consume'>;
  accounts: Pick<AccountRepository, 'verifyAccount'>;
  verificationKey: KeyObject;
};

type VerificationResult = 'verified' | 'invalid' | 'already_verified';
export type VerifyEmail = (input: z.infer<typeof emailVerificationInput>) => Promise<VerificationResult>;

export function createEmailVerificationService(deps: VerificationDependencies): VerifyEmail {
  return async ({ email, registrationId, code }) => {
    const digest = digestVerificationCode(code, registrationId, deps.verificationKey);
    const registration = await deps.challenges.consume(registrationId, digest, email);
    if (!registration) return 'invalid';
    return await deps.accounts.verifyAccount(registration) ? 'verified' : 'already_verified';
  };
}
