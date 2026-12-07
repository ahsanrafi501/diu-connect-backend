import { Router, urlencoded, type Request, type Response } from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  mcpAuthRouter,
  getOAuthProtectedResourceMetadataUrl,
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { AppContext } from '../shared/types.js';
import { AuthService, digest } from '../services/auth.service.js';
import { ProfileService } from '../services/profile.service.js';
import { ProjectService } from '../services/project.service.js';
import { OpportunityService } from '../services/opportunity.service.js';
import { requireActive } from '../services/policy.service.js';
import {
  profilePatchSchema,
  universityEmail,
  password,
  pageQuery,
  type ProfilePatch,
} from '../shared/validation.js';
import { invariant, AppError } from '../shared/errors.js';
import {
  DiuOAuthProvider,
  MCP_SCOPES,
  opaqueToken,
  type ConsentRequest,
} from './oauth.provider.js';

interface Preview {
  accountId: string;
  grantId: string;
  patch: ProfilePatch;
  state: 'pending' | 'approved';
}
const escape = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const html = (title: string, body: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)} — DIU Connect</title><body><main><h1>${escape(title)}</h1>${body}</main></body></html>`;
const previewKey = (id: string) => `mcp:preview:${digest(id)}`;
const requestToken = z.string().regex(/^[A-Za-z0-9_-]{40,60}$/);
const safeResult = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
});

/** Mount at application root: OAuth metadata, explicit browser consent and /mcp. */
export function createMcpRouter(ctx: AppContext) {
  const raw = process.env.MCP_PUBLIC_URL ?? `http://localhost:${ctx.config.PORT}`;
  const origin = new URL(raw);
  if (
    origin.username ||
    origin.password ||
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    (ctx.config.NODE_ENV === 'production' && origin.protocol !== 'https:')
  )
    throw new Error('MCP_PUBLIC_URL must be the public backend origin (HTTPS in production)');
  const provider = new DiuOAuthProvider(ctx, origin),
    router = Router(),
    auth = new AuthService(ctx),
    profiles = new ProfileService(ctx);
  const cookieOptions = {
    httpOnly: true,
    secure: ctx.config.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
  };
  router.use(['/mcp', '/oauth'], (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // Browser origins are checked independently from CORS. Non-browser MCP clients omit Origin.
  router.use('/mcp', (req, res, next) => {
    const value = req.get('origin');
    if (value && value !== origin.origin && value !== ctx.config.APP_ORIGIN)
      return res.status(403).json({ error: 'Untrusted origin' });
    next();
  });
  router.use(
    mcpAuthRouter({
      provider,
      issuerUrl: origin,
      resourceServerUrl: provider.resource,
      scopesSupported: MCP_SCOPES,
      resourceName: 'DIU Connect',
    }),
  );
  router.use(['/oauth/consent', '/mcp/approve'], urlencoded({ extended: false, limit: '16kb' }));
  const websiteSession = async (req: Request) => {
    const token = req.cookies?.diu_session;
    invariant(typeof token === 'string', 401, 'UNAUTHENTICATED', 'Sign in to DIU Connect first');
    const session = await auth.authenticate(token);
    invariant(!(await auth.isRevoked(session)), 401, 'UNAUTHENTICATED', 'Session has been revoked');
    return session;
  };
  const browserNonce = (res: Response) => {
    const nonce = opaqueToken();
    res.cookie('diu_mcp_csrf', nonce, { ...cookieOptions, maxAge: 600_000 });
    return nonce;
  };
  const verifyBrowserNonce = (req: Request) => {
    invariant(req.get('origin') === origin.origin, 403, 'CSRF', 'Invalid form origin');
    const cookie = req.cookies?.diu_mcp_csrf;
    invariant(
      typeof cookie === 'string' &&
        typeof req.body.csrf === 'string' &&
        digest(cookie) === digest(req.body.csrf),
      403,
      'CSRF',
      'Invalid form token',
    );
  };
  router.get('/oauth/consent', async (req, res) => {
    const id = requestToken.parse(req.query.request);
    const pending = await provider.read<ConsentRequest>('consent', id);
    invariant(pending, 400, 'INVALID_CONSENT', 'Authorization request expired');
    const nonce = browserNonce(res);
    let accountId: string | undefined;
    try {
      accountId = (await websiteSession(req)).accountId;
    } catch {}
    res
      .type('html')
      .send(
        html(
          'Connect your DIU Connect account',
          `<p>${escape(pending.clientName)} requests these permissions:</p><ul>${pending.scopes.map((s) => `<li>${escape(s)}</li>`).join('')}</ul><p>Only approve a client you recognize. You can revoke access later.</p><form method="post" action="/oauth/consent"><input type="hidden" name="request" value="${escape(id)}"><input type="hidden" name="csrf" value="${escape(nonce)}">${accountId ? '<p>You are signed in to DIU Connect.</p>' : '<p>Sign in with your verified DIU account to continue.</p><label>Email <input name="email" type="email" autocomplete="username" required></label><label>Password <input name="password" type="password" autocomplete="current-password" required></label>'}<button name="decision" value="approve">Approve connection</button><button name="decision" value="deny" formnovalidate>Cancel</button></form>`,
        ),
      );
  });
  router.post('/oauth/consent', async (req, res) => {
    verifyBrowserNonce(req);
    const id = requestToken.parse(req.body.request);
    const record = await provider.read<ConsentRequest>('consent', id);
    invariant(record, 400, 'INVALID_CONSENT', 'Authorization request expired');
    const decision = z.enum(['approve', 'deny']).parse(req.body.decision);
    if (decision === 'deny') {
      await ctx.redis.del(`mcp:consent:${digest(id)}`);
      const target = new URL(record.redirectUri);
      target.searchParams.set('error', 'access_denied');
      if (record.state) target.searchParams.set('state', record.state);
      res.redirect(target.href);
      return;
    }
    let accountId: string;
    if (typeof req.body.email === 'string') {
      const email = universityEmail.parse(req.body.email);
      for (const bucket of [
        `oauth-login:ip:${digest(req.ip ?? 'unknown')}`,
        `oauth-login:email:${digest(email)}`,
      ]) {
        const count = await ctx.redis.eval(
          "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],900) end;return n",
          { keys: [bucket], arguments: [] },
        );
        invariant(
          Number(count) <= 20,
          429,
          'RATE_LIMITED',
          'Too many sign-in attempts; retry later',
        );
      }
      const result = await auth.login(
        universityEmail.parse(req.body.email),
        password.parse(req.body.password),
      );
      accountId = result.account!.id;
      res.cookie('diu_session', result.token, {
        ...cookieOptions,
        maxAge: ctx.config.SESSION_TTL_SECONDS * 1000,
      });
    } else accountId = (await websiteSession(req)).accountId;
    // Bind one consent submission to one user; parallel replay cannot create extra grants.
    const consumed = await ctx.redis.getDel(`mcp:consent:${digest(id)}`);
    invariant(consumed, 409, 'CONSENT_CONSUMED', 'This request has already been used');
    res.redirect(await provider.approveConsent(record, accountId));
  });
  const loadPreview = async (id: string) => {
    const raw = await ctx.redis.get(previewKey(id));
    invariant(raw, 404, 'PREVIEW_EXPIRED', 'The proposed change expired or was already used');
    return JSON.parse(raw) as Preview;
  };
  router.get('/mcp/approve', async (req, res) => {
    const id = requestToken.parse(req.query.request);
    const record = await loadPreview(id);
    const session = await websiteSession(req);
    invariant(
      session.accountId === record.accountId,
      403,
      'FORBIDDEN',
      'This change belongs to another account',
    );
    await requireActive(ctx.prisma, session.accountId);
    const nonce = browserNonce(res);
    res
      .type('html')
      .send(
        html(
          'Review your profile change',
          `<p>This change affects only your DIU Connect profile. Review every field before approving.</p><pre>${escape(JSON.stringify(record.patch, null, 2))}</pre><form method="post" action="/mcp/approve"><input type="hidden" name="request" value="${escape(id)}"><input type="hidden" name="csrf" value="${escape(nonce)}"><button name="decision" value="approve">Approve this change</button><button name="decision" value="deny">Cancel</button></form>`,
        ),
      );
  });
  router.post('/mcp/approve', async (req, res) => {
    verifyBrowserNonce(req);
    const id = requestToken.parse(req.body.request);
    const record = await loadPreview(id),
      session = await websiteSession(req);
    invariant(
      session.accountId === record.accountId,
      403,
      'FORBIDDEN',
      'This change belongs to another account',
    );
    await requireActive(ctx.prisma, session.accountId);
    const decision = z.enum(['approve', 'deny']).parse(req.body.decision);
    if (decision === 'deny') {
      await ctx.redis.del(previewKey(id));
      res.type('html').send(html('Change cancelled', '<p>Your profile was not changed.</p>'));
      return;
    }
    invariant(
      await provider.read('grant', record.grantId),
      403,
      'LINK_REVOKED',
      'Account link expired or was revoked',
    );
    const link = await ctx.prisma.mcpAccountLink.findFirst({
      where: {
        accountId: record.accountId,
        externalGrantRef: digest(record.grantId),
        revokedAt: null,
      },
    });
    invariant(link, 403, 'LINK_REVOKED', 'Account link was revoked');
    // Update only a pending proposal and preserve its original TTL. An expired key is never recreated.
    const approved = await ctx.redis.eval(
      `local v=redis.call('GET',KEYS[1]); if not v then return 0 end; local d=cjson.decode(v); if d.state~='pending' then return 0 end; d.state='approved'; redis.call('SET',KEYS[1],cjson.encode(d),'KEEPTTL'); return 1`,
      { keys: [previewKey(id)], arguments: [] },
    );
    invariant(approved === 1, 409, 'PREVIEW_STATE', 'Proposal is no longer pending');
    res
      .type('html')
      .send(
        html(
          'Change approved',
          '<p>Return to ChatGPT to finish this approved change. No profile write has been made yet.</p>',
        ),
      );
  });
  router.get('/api/v1/mcp-links', async (req, res) => {
    const session = await websiteSession(req);
    res.json({
      data: await ctx.prisma.mcpAccountLink.findMany({
        where: { accountId: session.accountId },
        select: { id: true, linkedAt: true, revokedAt: true },
        orderBy: { linkedAt: 'desc' },
        take: 100,
      }),
    });
  });
  router.delete('/api/v1/mcp-links/:id', async (req, res) => {
    const session = await websiteSession(req);
    invariant(
      [ctx.config.APP_ORIGIN, origin.origin].includes(req.get('origin') ?? '') &&
        req.get('x-csrf-token') === session.csrfToken,
      403,
      'CSRF',
      'Invalid request token',
    );
    const id = z.string().uuid().parse(req.params.id);
    const changed = await ctx.prisma.mcpAccountLink.updateMany({
      where: { id, accountId: session.accountId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    invariant(changed.count, 404, 'LINK_NOT_FOUND', 'Active account link not found');
    res.status(204).end();
  });
  const bearer = requireBearerAuth({
    verifier: provider,
    expectedResource: provider.resource,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(provider.resource),
  });
  router.post('/mcp', bearer, async (req, res) => {
    const info = req.auth!;
    const accountId = z.string().uuid().parse(info.extra?.accountId);
    const grantId = z.string().parse(info.extra?.grantId);
    const server = new McpServer({ name: 'diu-connect', version: '1.0.0' });
    const guard = (scope: string, fn: () => Promise<unknown>) => async () => {
      try {
        invariant(
          info.scopes.includes(scope),
          403,
          'INSUFFICIENT_SCOPE',
          `Permission ${scope} is required`,
        );
        await provider.verifyAccessToken(info.token);
        return safeResult(await fn());
      } catch (e) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: e instanceof AppError ? e.message : 'Operation denied or unavailable',
            },
          ],
        };
      }
    };
    server.registerTool(
      'get_my_profile',
      {
        description: 'Read the connected member’s own profile.',
        inputSchema: {},
        annotations: { readOnlyHint: true },
      },
      async () => guard('profiles:read', () => profiles.own(accountId))(),
    );
    server.registerTool(
      'search_network',
      {
        description:
          'Search permitted members, projects or opportunities. Results respect current membership and privacy rules.',
        inputSchema: {
          kind: z.enum(['members', 'projects', 'opportunities']),
          query: z.string().max(100).default(''),
          page: z.number().int().min(1).max(10000).default(1),
          limit: z.number().int().min(1).max(50).default(20),
        },
        annotations: { readOnlyHint: true },
      },
      async ({ kind, query, page, limit }) =>
        guard('network:search', async () => {
          const input = pageQuery.parse({ q: query, page, limit });
          if (kind === 'members') return profiles.search(accountId, input);
          if (kind === 'projects') return new ProjectService(ctx).search(accountId, input);
          return new OpportunityService(ctx).search(accountId, input);
        })(),
    );
    server.registerTool(
      'prepare_my_profile_change',
      {
        description:
          'Validate and preview an own-profile change. The member must approve the returned URL in their signed-in browser before commit. Never claim this tool saved a profile.',
        inputSchema: { patch: profilePatchSchema },
        annotations: { readOnlyHint: false, destructiveHint: false },
      },
      async ({ patch }) =>
        guard('profiles:write', async () => {
          if (patch.skillIds)
            invariant(
              (await ctx.prisma.skill.count({
                where: { id: { in: [...new Set(patch.skillIds)] } },
              })) === new Set(patch.skillIds).size,
              400,
              'INVALID_SKILL',
              'Unknown skill',
            );
          if (patch.interestIds)
            invariant(
              (await ctx.prisma.interest.count({
                where: { id: { in: [...new Set(patch.interestIds)] } },
              })) === new Set(patch.interestIds).size,
              400,
              'INVALID_INTEREST',
              'Unknown interest',
            );
          const current = await profiles.own(accountId);
          invariant(
            current || patch.displayName,
            400,
            'DISPLAY_NAME_REQUIRED',
            'A display name is required for a new profile',
          );
          const id = opaqueToken();
          const record: Preview = {
            accountId,
            grantId,
            patch: { ...patch, expectedVersion: current?.version ?? 0 },
            state: 'pending',
          };
          await ctx.redis.set(previewKey(id), JSON.stringify(record), { EX: 600 });
          return {
            saved: false,
            previewId: id,
            changes: record.patch,
            approvalUrl: new URL(`/mcp/approve?request=${id}`, origin).href,
            expiresInSeconds: 600,
          };
        })(),
    );
    server.registerTool(
      'commit_my_profile_change',
      {
        description:
          'Commit a proposed own-profile change only after the member has approved it in the browser. Approval is single-use, expires, and is bound to this linked account and exact patch.',
        inputSchema: { previewId: requestToken },
        annotations: { readOnlyHint: false, destructiveHint: true },
      },
      async ({ previewId }) =>
        guard('profiles:write', async () => {
          const record = await loadPreview(previewId);
          invariant(
            record.accountId === accountId &&
              record.grantId === grantId &&
              record.state === 'approved',
            403,
            'APPROVAL_REQUIRED',
            'Approve this exact change in your signed-in browser first',
          );
          const consumed = await ctx.redis.eval(
            `local v=redis.call('GET',KEYS[1]);if not v then return '' end;local d=cjson.decode(v);if d.state~='approved' or d.accountId~=ARGV[1] or d.grantId~=ARGV[2] then return '' end;redis.call('DEL',KEYS[1]);return v`,
            { keys: [previewKey(previewId)], arguments: [accountId, grantId] },
          );
          invariant(
            consumed,
            409,
            'PREVIEW_CONSUMED',
            'The approved change expired or was already used',
          );
          await provider.verifyAccessToken(info.token);
          return { saved: true, profile: await profiles.updateOwn(accountId, record.patch) };
        })(),
    );
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: [origin.host],
      allowedOrigins: [origin.origin, ctx.config.APP_ORIGIN],
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  router.all('/mcp', (_req, res) =>
    res
      .status(405)
      .set('Allow', 'POST')
      .json({ error: 'Use POST with the stateless MCP transport' }),
  );
  return router;
}
