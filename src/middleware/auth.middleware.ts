import type { RequestHandler } from 'express';
import { timingSafeEqual } from 'node:crypto';
import type { AppContext } from '../shared/types.js';
import { AuthService } from '../services/auth.service.js';
import { invariant } from '../shared/errors.js';
export function authenticate(ctx: AppContext): RequestHandler {
  const auth = new AuthService(ctx);
  return async (req, _res, next) => {
    const token = req.cookies?.diu_session;
    invariant(
      typeof token === 'string' && token.length <= 128,
      401,
      'UNAUTHENTICATED',
      'Sign in is required',
    );
    const session = await auth.authenticate(token);
    req.principal = { accountId: session.accountId, sessionId: token };
    req.session = session;
    req.sessionToken = token;
    next();
  };
}
export function requireCsrf(ctx: AppContext): RequestHandler {
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    invariant(
      req.get('origin') === ctx.config.APP_ORIGIN,
      403,
      'ORIGIN_DENIED',
      'Request origin is not allowed',
    );
    const supplied = req.get('x-csrf-token');
    const expected = req.session?.csrfToken;
    invariant(
      supplied &&
        expected &&
        Buffer.byteLength(supplied) === Buffer.byteLength(expected) &&
        timingSafeEqual(Buffer.from(supplied), Buffer.from(expected)),
      403,
      'CSRF_DENIED',
      'A valid CSRF token is required',
    );
    next();
  };
}
export function requireOrigin(ctx: AppContext): RequestHandler {
  return (req, _res, next) => {
    invariant(
      req.get('origin') === ctx.config.APP_ORIGIN,
      403,
      'ORIGIN_DENIED',
      'Request origin is not allowed',
    );
    next();
  };
}
