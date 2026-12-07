import type { z } from 'zod';
import type { loginInput } from '../shared/validation.js';
import type { AccountRepository } from './account-repository.js';
import { verifyPassword } from './password.js';
import type { SessionStore } from './session-store.js';

// Keep bcrypt work comparable when the email has no account.
const dummyPasswordHash = '$2b$12$zLEtTHg6vql3M/PNu4YckuEWKz63yMeAQtVs3IHyGo9NZBzPofmJ.';

type LoginResult =
  | { status: 'invalid' }
  | { status: 'limited' }
  | {
      status: 'authenticated';
      token: string;
      csrfToken: string;
      account: { id: string; email: string; emailVerifiedAt: Date };
    };

export type Login = (input: z.infer<typeof loginInput>) => Promise<LoginResult>;

export function createLoginService(
  accounts: Pick<AccountRepository, 'findCredentials'>,
  sessions: Pick<SessionStore, 'create' | 'reserveLoginAttempt'>,
): Login {
  return async ({ email, password }) => {
    if (!(await sessions.reserveLoginAttempt(email))) return { status: 'limited' };

    const account = await accounts.findCredentials(email);
    const validPassword = await verifyPassword(password, account?.passwordHash ?? dummyPasswordHash);
    if (!account?.emailVerifiedAt || account.status !== 'ACTIVE' || !validPassword) return { status: 'invalid' };

    const session = await sessions.create(account.id);
    return {
      status: 'authenticated',
      ...session,
      account: { id: account.id, email: account.email, emailVerifiedAt: account.emailVerifiedAt },
    };
  };
}
