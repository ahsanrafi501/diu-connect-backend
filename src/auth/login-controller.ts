import type { RequestHandler } from 'express';
import { loginInput } from '../shared/validation.js';
import type { Login } from './login-service.js';
import { sessionCookieName, sessionCookieOptions } from './session-cookie.js';

export type LoginOptions = {
  login: Login;
  sessionLifetimeSeconds: number;
  secureCookie: boolean;
};

export function createLoginHandler(options?: LoginOptions): RequestHandler {
  return async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const parsed = loginInput.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: 'INVALID_LOGIN', message: 'Enter a DIU email and a valid password.' },
      });
      return;
    }
    if (!options) {
      response.status(503).json({
        error: { code: 'LOGIN_UNAVAILABLE', message: 'Sign-in is temporarily unavailable.' },
      });
      return;
    }

    try {
      const result = await options.login(parsed.data);
      if (result.status === 'limited') {
        response.status(429).json({
          error: { code: 'LOGIN_RATE_LIMITED', message: 'Too many sign-in attempts. Try again in a minute.' },
        });
        return;
      }
      if (result.status === 'invalid') {
        response.status(401).json({
          error: { code: 'INVALID_CREDENTIALS', message: 'The email or password is incorrect, or the account is unverified.' },
        });
        return;
      }
      response.cookie(sessionCookieName, result.token, {
        ...sessionCookieOptions(options.secureCookie),
        maxAge: options.sessionLifetimeSeconds * 1000,
      });
      response.status(200).json({ data: { account: result.account, csrfToken: result.csrfToken } });
    } catch {
      console.error('Sign-in could not complete');
      response.status(503).json({
        error: { code: 'LOGIN_UNAVAILABLE', message: 'Sign-in is temporarily unavailable.' },
      });
    }
  };
}
