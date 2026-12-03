import { timingSafeEqual } from 'node:crypto';
import type { AccountRepository } from './account-repository.js';
import { sessionTokenPattern } from './session-cookie.js';
import type { SessionStore } from './session-store.js';

export function matchesCsrfToken(supplied: string | undefined, expected: string): boolean {
  return Boolean(supplied && sessionTokenPattern.test(supplied) && sessionTokenPattern.test(expected)
    && timingSafeEqual(Buffer.from(supplied), Buffer.from(expected)));
}

export function createSessionService(
  accounts: Pick<AccountRepository, 'findVerifiedAccount'>,
  sessions: Pick<SessionStore, 'find' | 'revoke'>,
) {
  return {
    async current(token: string) {
      const session = await sessions.find(token);
      if (!session) return null;
      const account = await accounts.findVerifiedAccount(session.accountId);
      if (!account) return null;
      return {
        account: { ...account, status: 'ACTIVE', accessRoles: [] },
        csrfToken: session.csrfToken,
      };
    },

    async logout(token: string, supplied: string | undefined) {
      const session = await sessions.find(token);
      if (!session) return 'invalid_session';
      if (!matchesCsrfToken(supplied, session.csrfToken)) {
        return 'invalid_csrf';
      }
      await sessions.revoke(token);
      return 'revoked';
    },
  };
}
