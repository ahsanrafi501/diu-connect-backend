import type { RequestHandler } from 'express';
import type { AppContext } from '../shared/types.js';
import { digest } from '../services/auth.service.js';
import { AppError } from '../shared/errors.js';
export function rateLimit(
  ctx: AppContext,
  prefix: string,
  limit: number,
  seconds: number,
): RequestHandler {
  return async (req, res, next) => {
    const key = `limit:${prefix}:${digest(req.ip ?? 'unknown')}`;
    const count = await ctx.redis.eval(
      `local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n`,
      { keys: [key], arguments: [String(seconds)] },
    );
    if (Number(count) > limit) {
      res.setHeader('Retry-After', seconds);
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again later.');
    }
    next();
  };
}
