import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { AppContext } from '../shared/types.js';
import type { Services } from '../services/index.js';
import { password, universityEmail } from '../shared/validation.js';
const registrationId = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export function authControllers(
  ctx: AppContext,
  services: Services,
): Record<string, RequestHandler> {
  const cookie = {
    httpOnly: true,
    secure: ctx.config.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: ctx.config.SESSION_TTL_SECONDS * 1000,
  };
  return {
    register: async (req, res) => {
      const x = z.object({ email: universityEmail, password }).strict().parse(req.body);
      res.status(202).json({ data: await services.auth.register(x.email, x.password) });
    },
    resend: async (req, res) => {
      const x = z.object({ email: universityEmail, registrationId }).strict().parse(req.body);
      res
        .status(202)
        .json({ data: await services.auth.sendVerification(x.email, x.registrationId) });
    },
    verify: async (req, res) => {
      const x = z
        .object({ email: universityEmail, code: z.string().regex(/^\d{6}$/), registrationId })
        .strict()
        .parse(req.body);
      res.json({ data: await services.auth.verifyEmail(x.email, x.code, x.registrationId) });
    },
    login: async (req, res) => {
      const x = z.object({ email: universityEmail, password }).strict().parse(req.body);
      const { token, ...data } = await services.auth.login(x.email, x.password);
      res.cookie('diu_session', token, cookie);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ data });
    },
    me: async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const account = await ctx.prisma.account.findUnique({
        where: { id: req.principal!.accountId },
        select: {
          id: true,
          email: true,
          status: true,
          emailVerifiedAt: true,
          accessRoles: { select: { role: { select: { code: true } } } },
        },
      });
      res.json({ data: { account, csrfToken: req.session!.csrfToken } });
    },
    logout: async (req, res) => {
      await services.auth.logout(req.sessionToken!);
      res.clearCookie('diu_session', { ...cookie, maxAge: undefined });
      res.json({ data: { loggedOut: true } });
    },
    logoutAll: async (req, res) => {
      await services.auth.logoutAll(req.principal!.accountId);
      res.clearCookie('diu_session', { ...cookie, maxAge: undefined });
      res.json({ data: { loggedOut: true } });
    },
  };
}
