import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { createClient } from 'redis';
import bcrypt from 'bcryptjs';
import { createPrisma } from '../src/config/database.js';
import { loadConfig } from '../src/config/env.js';
import { AuthService, digest } from '../src/services/auth.service.js';
import { ProfileService } from '../src/services/profile.service.js';
import { createMcpRouter } from '../src/mcp/router.js';
import type { AppContext } from '../src/shared/types.js';
import { AppError } from '../src/shared/errors.js';

const required = Boolean(
  process.env.DIU_INTEGRATION_TEST === '1' && process.env.DATABASE_URL && process.env.REDIS_URL,
);
describe.skipIf(!required)('MCP OAuth and confirmed profile changes', () => {
  let ctx: AppContext, app: express.Express, accountId: string, cookie: string, otherCookie: string;
  const origin = 'http://localhost:4000',
    resource = origin + '/mcp',
    redirectUri = 'https://client.example/callback';
  beforeAll(async () => {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
    const redis = createClient({ url: config.REDIS_URL });
    await redis.connect();
    ctx = {
      config,
      redis: redis as AppContext['redis'],
      prisma: createPrisma(config.DATABASE_URL),
      mailer: { async sendVerification() {} },
    };
    await ctx.prisma.$connect();
    const password = 'Correct horse battery 123!',
      hash = await bcrypt.hash(password, 4),
      auth = new AuthService(ctx);
    const a = await ctx.prisma.account.create({
      data: {
        email: `mcp-${randomUUID()}@diu.edu.bd`,
        passwordHash: hash,
        emailVerifiedAt: new Date(),
        profile: { create: { displayName: 'MCP Member' } },
      },
    });
    accountId = a.id;
    cookie = `diu_session=${(await auth.login(a.email, password)).token}`;
    const b = await ctx.prisma.account.create({
      data: {
        email: `other-${randomUUID()}@diu.edu.bd`,
        passwordHash: hash,
        emailVerifiedAt: new Date(),
      },
    });
    otherCookie = `diu_session=${(await auth.login(b.email, password)).token}`;
    app = express();
    app.use(express.json(), cookieParser(), createMcpRouter(ctx));
    app.use(
      (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        res
          .status(err instanceof AppError ? err.status : 400)
          .json({ error: err instanceof Error ? err.message : 'Request failed' });
      },
    );
  });
  afterAll(async () => {
    if (ctx) {
      await ctx.prisma.$disconnect();
      await ctx.redis.quit();
    }
  });
  async function authorize(scopes = 'profiles:read profiles:write') {
    const registration = await request(app)
      .post('/register')
      .send({
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: 'none',
        client_name: 'Integration Test Client',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      });
    expect(registration.status).toBe(201);
    const clientId = registration.body.client_id as string,
      verifier = randomBytes(40).toString('base64url'),
      challenge = createHash('sha256').update(verifier).digest('base64url');
    const authorization = await request(app).get('/authorize').query({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope: scopes,
      state: 'test-state',
      resource,
    });
    expect(authorization.status).toBe(302);
    const consentUrl = new URL(authorization.headers.location!);
    const consent = await request(app).get(consentUrl.pathname + consentUrl.search);
    expect(consent.status).toBe(200);
    const csrf = consent.text.match(/name="csrf" value="([^"]+)"/)![1]!;
    const decision = await request(app)
      .post('/oauth/consent')
      .set('Origin', origin)
      .set('Cookie', [cookie, `diu_mcp_csrf=${csrf}`])
      .type('form')
      .send({ request: consentUrl.searchParams.get('request'), csrf, decision: 'approve' });
    expect(decision.status).toBe(302);
    const target = new URL(decision.headers.location!);
    expect(target.searchParams.get('state')).toBe('test-state');
    return { clientId, verifier, code: target.searchParams.get('code')! };
  }
  async function token(flow: Awaited<ReturnType<typeof authorize>>, verifier = flow.verifier) {
    return request(app).post('/token').type('form').send({
      grant_type: 'authorization_code',
      client_id: flow.clientId,
      code: flow.code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      resource,
    });
  }
  async function linked(scopes?: string) {
    const flow = await authorize(scopes);
    const result = await token(flow);
    expect(result.status).toBe(200);
    return {
      ...flow,
      access: result.body.access_token as string,
      refresh: result.body.refresh_token as string,
    };
  }
  async function tool(access: string, name: string, args: unknown = {}) {
    return request(app)
      .post('/mcp')
      .set('Host', 'localhost:4000')
      .set('Accept', 'application/json, text/event-stream')
      .set('Authorization', `Bearer ${access}`)
      .send({
        jsonrpc: '2.0',
        id: randomUUID(),
        method: 'tools/call',
        params: { name, arguments: args },
      });
  }
  function data(response: request.Response) {
    expect(response.status).toBe(200);
    expect(response.body.result?.isError).not.toBe(true);
    return JSON.parse(response.body.result.content[0].text);
  }
  async function approve(url: string, decision = 'approve', sessionCookie = cookie) {
    const target = new URL(url);
    const page = await request(app)
      .get(target.pathname + target.search)
      .set('Cookie', sessionCookie);
    if (page.status !== 200) return page;
    const csrf = page.text.match(/name="csrf" value="([^"]+)"/)![1]!;
    return request(app)
      .post('/mcp/approve')
      .set('Origin', origin)
      .set('Cookie', [sessionCookie, `diu_mcp_csrf=${csrf}`])
      .type('form')
      .send({ request: target.searchParams.get('request'), csrf, decision });
  }
  it('advertises audience-specific protected resource metadata', async () => {
    const response = await request(app).get('/.well-known/oauth-protected-resource/mcp');
    expect(response.status).toBe(200);
    expect(response.body.resource).toBe(resource);
    expect(response.body.authorization_servers).toContain(origin + '/');
  });
  it('rejects wrong PKCE and prevents authorization code replay', async () => {
    const flow = await authorize();
    expect((await token(flow, randomBytes(40).toString('base64url'))).status).toBe(400);
    expect((await token(flow)).status).toBe(200);
    expect((await token(flow)).status).toBe(400);
  });
  it('requires bearer authorization, not only a website cookie', async () => {
    const response = await request(app)
      .post('/mcp')
      .set('Cookie', cookie)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toContain('resource_metadata');
  });
  it('reads only the connected profile and checks scopes', async () => {
    const link = await linked('profiles:read');
    expect(data(await tool(link.access, 'get_my_profile')).accountId).toBe(accountId);
    const denied = await tool(link.access, 'prepare_my_profile_change', {
      patch: { bio: 'Unauthorized' },
    });
    expect(denied.body.result.isError).toBe(true);
  });
  it('does not write a cancelled or unapproved proposal', async () => {
    const link = await linked(),
      before = await new ProfileService(ctx).own(accountId);
    const preview = data(
      await tool(link.access, 'prepare_my_profile_change', { patch: { bio: 'Cancelled edit' } }),
    );
    const early = await tool(link.access, 'commit_my_profile_change', {
      previewId: preview.previewId,
    });
    expect(early.body.result.isError).toBe(true);
    expect((await approve(preview.approvalUrl, 'deny')).status).toBe(200);
    const cancelled = await tool(link.access, 'commit_my_profile_change', {
      previewId: preview.previewId,
    });
    expect(cancelled.body.result.isError).toBe(true);
    expect((await new ProfileService(ctx).own(accountId))?.bio).toBe(before?.bio);
  });
  it('binds browser approval to the owner and commits exactly once', async () => {
    const link = await linked(),
      preview = data(
        await tool(link.access, 'prepare_my_profile_change', {
          patch: { bio: 'Approved exact change' },
        }),
      );
    expect((await approve(preview.approvalUrl, 'approve', otherCookie)).status).toBe(403);
    expect((await approve(preview.approvalUrl)).status).toBe(200);
    expect(
      data(await tool(link.access, 'commit_my_profile_change', { previewId: preview.previewId }))
        .saved,
    ).toBe(true);
    expect(
      (await tool(link.access, 'commit_my_profile_change', { previewId: preview.previewId })).body
        .result.isError,
    ).toBe(true);
    expect((await new ProfileService(ctx).own(accountId))?.bio).toBe('Approved exact change');
  });
  it('does not silently overwrite a newer website update', async () => {
    const link = await linked(),
      preview = data(
        await tool(link.access, 'prepare_my_profile_change', { patch: { bio: 'Stale proposal' } }),
      );
    await approve(preview.approvalUrl);
    await new ProfileService(ctx).updateOwn(accountId, { bio: 'New website update' });
    const outcome = await tool(link.access, 'commit_my_profile_change', {
      previewId: preview.previewId,
    });
    expect(outcome.body.result.isError).toBe(true);
    expect((await new ProfileService(ctx).own(accountId))?.bio).toBe('New website update');
  });
  it('rotates refresh tokens and revokes the complete linked grant', async () => {
    const link = await linked();
    const refresh = () =>
      request(app).post('/token').type('form').send({
        grant_type: 'refresh_token',
        client_id: link.clientId,
        refresh_token: link.refresh,
        resource,
      });
    const results = await Promise.all([refresh(), refresh()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    const access = results.find((r) => r.status === 200)!.body.access_token;
    expect((await tool(access, 'get_my_profile')).status).toBe(200);
    expect(
      (
        await request(app)
          .post('/revoke')
          .type('form')
          .send({ client_id: link.clientId, token: access })
      ).status,
    ).toBe(200);
    expect((await tool(access, 'get_my_profile')).status).toBe(401);
    expect((await tool(link.access, 'get_my_profile')).status).toBe(401);
  });
  it('enforces token audience and rejects untrusted browser origins', async () => {
    const link = await linked();
    const value = JSON.parse((await ctx.redis.get(`mcp:access:${digest(link.access)}`))!);
    const key = `mcp:grant:${digest(value.grantId)}`,
      grant = JSON.parse((await ctx.redis.get(key))!);
    await ctx.redis.set(key, JSON.stringify({ ...grant, resource: 'https://wrong.example/mcp' }), {
      EX: 600,
    });
    expect((await tool(link.access, 'get_my_profile')).status).toBe(401);
    const originAttempt = await request(app)
      .post('/mcp')
      .set('Origin', 'https://evil.example')
      .set('Authorization', `Bearer ${link.access}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(originAttempt.status).toBe(403);
  });
});
