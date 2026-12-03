import type { Request, RequestHandler, Response } from 'express';
import { readSessionCookie, sessionCookieName, sessionCookieOptions } from './session-cookie.js';
import type { createSessionService } from './session-service.js';

export type SessionAccess = ReturnType<typeof createSessionService>;

function signInRequired(response: Response): void {
  response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in is required.' } });
}

export function createSessionHandlers(
  sessions: SessionAccess | undefined,
  secureCookie: boolean,
): { current: RequestHandler; logout: RequestHandler } {
  function withSession(
    handle: (request: Request, response: Response, access: SessionAccess, token: string) => Promise<void>,
  ): RequestHandler {
    return async (request, response) => {
      response.setHeader('Cache-Control', 'no-store');
      const token = readSessionCookie(request.get('Cookie'));
      if (!token) {
        signInRequired(response);
        return;
      }
      try {
        if (sessions) {
          await handle(request, response, sessions, token);
          return;
        }
      } catch {
        console.error('Session request could not complete');
      }
      response.status(503).json({
        error: { code: 'SESSION_UNAVAILABLE', message: 'Session access is temporarily unavailable.' },
      });
    };
  }

  return {
    current: withSession(async (_request, response, access, token) => {
      const current = await access.current(token);
      if (!current) {
        signInRequired(response);
        return;
      }
      response.status(200).json({ data: current });
    }),

    logout: withSession(async (request, response, access, token) => {
      const result = await access.logout(token, request.get('X-CSRF-Token'));
      if (result === 'invalid_session') {
        signInRequired(response);
        return;
      }
      if (result === 'invalid_csrf') {
        response.status(403).json({
          error: { code: 'CSRF_DENIED', message: 'A valid CSRF token is required.' },
        });
        return;
      }
      response.clearCookie(sessionCookieName, sessionCookieOptions(secureCookie));
      response.status(200).json({ data: { loggedOut: true } });
    }),
  };
}
