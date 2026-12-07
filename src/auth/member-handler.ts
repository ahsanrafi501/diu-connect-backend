import type { Request, RequestHandler, Response } from 'express';
import type { SessionAccess } from './session-controller.js';
import { readSessionCookie } from './session-cookie.js';
import { matchesCsrfToken } from './session-service.js';

export function withVerifiedMember(
  sessions: SessionAccess | undefined,
  handle: (request: Request, response: Response, accountId: string, sessionToken: string) => Promise<void>,
  requireCsrf = false,
  requireModerator = false,
): RequestHandler {
  return async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const token = readSessionCookie(request.get('Cookie'));
    try {
      const session = token && await sessions?.current(token);
      if (!token || !session) {
        response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in is required.' } });
        return;
      }
      if (requireCsrf && !matchesCsrfToken(request.get('X-CSRF-Token'), session.csrfToken)) {
        response.status(403).json({ error: { code: 'CSRF_DENIED', message: 'A valid CSRF token is required.' } });
        return;
      }
      if (requireModerator && !session.account.accessRoles.some(({ role }) => role.code === 'MODERATOR')) {
        response.status(403).json({ error: { code: 'MODERATOR_REQUIRED', message: 'Moderator access is required.' } });
        return;
      }
      await handle(request, response, session.account.id, token);
    } catch {
      console.error('Member request could not complete');
      response.status(503).json({ error: { code: 'MEMBER_UNAVAILABLE', message: 'This member feature is temporarily unavailable.' } });
    }
  };
}
