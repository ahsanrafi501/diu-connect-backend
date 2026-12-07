import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { createClient } from 'redis';
import { SMTPServer } from 'smtp-server';
import { createPrisma } from '../src/config/database.js';
import { loadConfig } from '../src/config/env.js';
import { createMailer } from '../src/config/mailer.js';
import { AuthService, digest } from '../src/services/auth.service.js';
import { ProfileService } from '../src/services/profile.service.js';
import { ProjectService } from '../src/services/project.service.js';
import { OpportunityService } from '../src/services/opportunity.service.js';
import { projectPatchSchema, opportunityPatchSchema } from '../src/controllers/schemas.js';
import { ConnectionService } from '../src/services/connection.service.js';
import { AffiliationService } from '../src/services/affiliation.service.js';
import { universityEmail, password, profilePatchSchema } from '../src/shared/validation.js';
import type { AppContext } from '../src/shared/types.js';

const required = Boolean(
  process.env.DIU_INTEGRATION_TEST === '1' && process.env.DATABASE_URL && process.env.REDIS_URL,
);
describe.skipIf(!required)('PostgreSQL + Redis backend integration', () => {
  let ctx: AppContext;
  let hash: string;
  let departmentId: string;
  const mail = new Map<string, string>();
  const strongPassword = 'Correct horse battery 123!';
  beforeAll(async () => {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
    const redis = createClient({ url: config.REDIS_URL });
    await redis.connect();
    ctx = {
      config,
      redis: redis as AppContext['redis'],
      prisma: createPrisma(config.DATABASE_URL),
      mailer: {
        async sendVerification(email, code) {
          mail.set(email, code);
        },
      },
    };
    await ctx.prisma.$connect();
    hash = await bcrypt.hash(strongPassword, 4);
    departmentId = (
      await ctx.prisma.department.upsert({
        where: { code: 'SWE' },
        update: {},
        create: { code: 'SWE', name: 'Software Engineering' },
      })
    ).id;
  });
  afterAll(async () => {
    if (ctx) {
      await ctx.prisma.$disconnect();
      await ctx.redis.quit();
    }
  });
  async function member(verified = true) {
    return ctx.prisma.account.create({
      data: {
        email: `test-${randomUUID()}@diu.edu.bd`,
        passwordHash: hash,
        emailVerifiedAt: new Date(),
        profile: { create: { displayName: 'Test Member' } },
        ...(verified
          ? {
              affiliations: {
                create: {
                  departmentId,
                  kind: 'STUDENT',
                  startYear: 2023,
                  verificationRequests: { create: { status: 'APPROVED', reviewedAt: new Date() } },
                },
              },
            }
          : {}),
      },
    });
  }
  it.each([
    'student@gmail.com',
    'student@sub.diu.edu.bd',
    'student@diu.edu.bd.evil',
    'student@dіu.edu.bd',
  ])('rejects non-DIU email %s', (email) => {
    expect(universityEmail.safeParse(email).success).toBe(false);
  });
  it('normalizes exact university email and rejects password truncation', () => {
    expect(universityEmail.parse(' Student@DIU.EDU.BD ')).toBe('student@diu.edu.bd');
    expect(password.safeParse('😀'.repeat(20)).success).toBe(false);
  });
  it('does not allow authority fields through a profile patch', () => {
    expect(
      profilePatchSchema.safeParse({
        displayName: 'Name',
        accountId: randomUUID(),
        isVerified: true,
      }).success,
    ).toBe(false);
  });
  it('stores only a hashed challenge; requires the initiating registration ID and consumes code once', async () => {
    const auth = new AuthService(ctx),
      email = `registration-${randomUUID()}@diu.edu.bd`;
    const result = await auth.register(email, strongPassword);
    const code = mail.get(email)!;
    expect(code).toMatch(/^\d{6}$/);
    const keys = await ctx.redis.keys(`*${digest(email)}*`);
    const values = await Promise.all(keys.map((key) => ctx.redis.get(key)));
    expect(values.filter(Boolean).join(' ')).not.toContain(`"${code}"`);
    expect(await ctx.prisma.account.findUnique({ where: { email } })).toBeNull();
    await expect(auth.verifyEmail(email, code, randomUUID())).rejects.toThrow();
    const outcomes = await Promise.allSettled([
      auth.verifyEmail(email, code, result.registrationId),
      auth.verifyEmail(email, code, result.registrationId),
    ]);
    expect(outcomes.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const account = await ctx.prisma.account.findUniqueOrThrow({ where: { email } });
    expect(account.emailVerifiedAt).not.toBeNull();
    expect(account.passwordHash).not.toBe(strongPassword);
    expect(await bcrypt.compare(strongPassword, account.passwordHash)).toBe(true);
  });
  it('does not preserve an attacker-selected password across a later verified registration', async () => {
    const auth = new AuthService(ctx),
      email = `prereg-${randomUUID()}@diu.edu.bd`,
      attackerPassword = 'Attacker chose this password 123!';
    await auth.register(email, attackerPassword);
    await ctx.redis.del(`verify-resend:${digest(email)}`);
    const victim = await auth.register(email, strongPassword);
    await auth.verifyEmail(email, mail.get(email)!, victim.registrationId);
    await expect(auth.login(email, attackerPassword)).rejects.toThrow();
    expect((await auth.login(email, strongPassword)).account?.email).toBe(email);
  });
  it('enforces HTTP email validation, cookies, CSRF and profile ownership boundaries', async () => {
    const app = createApp(ctx),
      origin = ctx.config.APP_ORIGIN,
      email = `http-${randomUUID()}@diu.edu.bd`;
    const invalid = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', origin)
      .send({ email: 'person@diu.edu.bd.evil', password: strongPassword });
    expect(invalid.status).toBe(400);
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', origin)
      .send({ email, password: strongPassword });
    expect(registration.status).toBe(202);
    const verification = await request(app)
      .post('/api/v1/auth/verify-email')
      .set('Origin', origin)
      .send({
        email,
        code: mail.get(email),
        registrationId: registration.body.data.registrationId,
      });
    expect(verification.status).toBe(200);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email, password: strongPassword });
    expect(login.status).toBe(200);
    expect(JSON.stringify(login.body)).not.toContain('passwordHash');
    expect(login.body.data.token).toBeUndefined();
    const cookie = login.headers['set-cookie'] as unknown as string[];
    expect(cookie[0]).toContain('HttpOnly');
    expect(
      (
        await request(app)
          .patch('/api/v1/profiles/me')
          .set('Cookie', cookie)
          .set('Origin', origin)
          .send({ displayName: 'HTTP Member' })
      ).status,
    ).toBe(403);
    const csrf = login.body.data.csrfToken;
    expect(
      (
        await request(app)
          .patch('/api/v1/profiles/me')
          .set('Cookie', cookie)
          .set('Origin', origin)
          .set('X-CSRF-Token', csrf)
          .send({ displayName: 'HTTP Member', accountId: randomUUID() })
      ).status,
    ).toBe(400);
    const update = await request(app)
      .patch('/api/v1/profiles/me')
      .set('Cookie', cookie)
      .set('Origin', origin)
      .set('X-CSRF-Token', csrf)
      .send({ displayName: 'HTTP Member' });
    expect(update.status).toBe(200);
    expect(
      (await request(app).get('/api/v1/profiles?limit=5000').set('Cookie', cookie)).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/logout')
          .set('Cookie', cookie)
          .set('Origin', origin)
          .set('X-CSRF-Token', csrf)
      ).status,
    ).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
  it('rejects expired verification challenges', async () => {
    const auth = new AuthService(ctx),
      email = `expired-${randomUUID()}@diu.edu.bd`;
    const result = await auth.register(email, strongPassword);
    const code = mail.get(email)!;
    for (const key of await ctx.redis.keys(`*${digest(email)}*`)) {
      if ((await ctx.redis.get(key))?.includes('hash')) await ctx.redis.del(key);
    }
    await expect(auth.verifyEmail(email, code, result.registrationId)).rejects.toThrow();
    expect(await ctx.prisma.account.findUnique({ where: { email } })).toBeNull();
  });
  it('locks a challenge after repeated incorrect codes', async () => {
    const auth = new AuthService(ctx),
      email = `attempts-${randomUUID()}@diu.edu.bd`;
    const result = await auth.register(email, strongPassword),
      actual = mail.get(email)!;
    const wrong = actual === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++)
      await expect(auth.verifyEmail(email, wrong, result.registrationId)).rejects.toThrow();
    await expect(auth.verifyEmail(email, actual, result.registrationId)).rejects.toThrow();
  });
  it('authenticates only verified active accounts and revokes Redis sessions', async () => {
    const account = await member(),
      auth = new AuthService(ctx),
      login = await auth.login(account.email, strongPassword);
    expect((await auth.authenticate(login.token)).accountId).toBe(account.id);
    await auth.logout(login.token);
    await expect(auth.authenticate(login.token)).rejects.toThrow();
    await ctx.prisma.account.update({ where: { id: account.id }, data: { emailVerifiedAt: null } });
    await expect(auth.login(account.email, strongPassword)).rejects.toThrow();
  });
  it('filters private profiles and rejects stale own-profile changes', async () => {
    const a = await member(),
      b = await member(),
      profiles = new ProfileService(ctx);
    await profiles.updateOwn(b.id, {
      displayName: 'Secret Person',
      visibility: 'PRIVATE',
      expectedVersion: 1,
    });
    await expect(profiles.get(a.id, b.id)).rejects.toThrow();
    const results = await profiles.search(a.id, { page: 1, limit: 50, q: 'Secret Person' });
    expect(results).toHaveLength(0);
    await expect(profiles.updateOwn(b.id, { bio: 'stale', expectedVersion: 1 })).rejects.toThrow();
    expect((await profiles.own(b.id))?.displayName).toBe('Secret Person');
  });
  it('requires approved affiliation for network participation', async () => {
    const account = await member(false);
    await expect(
      new ProfileService(ctx).search(account.id, { page: 1, limit: 20 }),
    ).rejects.toThrow();
  });
  it('prevents two applications from consuming one final role place', async () => {
    const owner = await member(),
      a = await member(),
      b = await member(),
      service = new ProjectService(ctx);
    const project = await service.create(owner.id, {
      title: 'Cross department business',
      description: 'Build a university collaboration product.',
      stage: 'IDEA',
      compensationKind: 'UNPAID',
      roles: [{ title: 'Developer', capacity: 1, expectedHours: 5, skillIds: [] }],
    });
    const role = project.roles[0]!;
    const first = await service.apply(a.id, role.id, 'I can build the backend.'),
      second = await service.apply(b.id, role.id, 'I can build the frontend.');
    await expect(service.decide(a.id, first.id, 'ACCEPTED')).rejects.toThrow();
    const results = await Promise.allSettled([
      service.decide(owner.id, first.id, 'ACCEPTED'),
      service.decide(owner.id, second.id, 'ACCEPTED'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await ctx.prisma.projectApplication.count({
        where: { projectRoleId: role.id, status: 'ACCEPTED' },
      }),
    ).toBe(1);
  });
  it('allows only owner metadata edits on open projects', async () => {
    const owner = await member(),
      stranger = await member(),
      service = new ProjectService(ctx),
      project = await service.create(owner.id, {
        title: 'Original project',
        description: 'A cross department university project.',
        stage: 'IDEA',
        compensationKind: 'UNPAID',
        roles: [{ title: 'Developer', capacity: 1, expectedHours: 4 }],
      });
    expect((await service.update(owner.id, project.id, { title: 'Updated project' })).title).toBe(
      'Updated project',
    );
    await expect(service.update(stranger.id, project.id, { title: 'Not mine' })).rejects.toThrow();
    expect(
      projectPatchSchema.safeParse({ ownerId: stranger.id, status: 'CLOSED', roles: [] }).success,
    ).toBe(false);
    await service.close(owner.id, project.id);
    await expect(service.update(owner.id, project.id, { title: 'Closed edit' })).rejects.toThrow();
  });
  it('requires a current publisher and owner for opportunity edits', async () => {
    const owner = await member(),
      stranger = await member();
    await ctx.prisma.affiliation.updateMany({
      where: { accountId: owner.id },
      data: { kind: 'ALUMNUS' },
    });
    await ctx.prisma.affiliation.updateMany({
      where: { accountId: stranger.id },
      data: { kind: 'FACULTY' },
    });
    const service = new OpportunityService(ctx),
      opportunity = await service.create(owner.id, {
        title: 'Original opportunity',
        description: 'An internship shared by an approved alumnus.',
        type: 'INTERNSHIP',
        eligibility: 'Current students',
        locationMode: 'REMOTE',
      });
    expect(
      (await service.update(owner.id, opportunity.id, { title: 'Updated opportunity' })).title,
    ).toBe('Updated opportunity');
    await expect(
      service.update(stranger.id, opportunity.id, { title: 'Not mine' }),
    ).rejects.toThrow();
    expect(
      opportunityPatchSchema.safeParse({ authorId: stranger.id, status: 'REMOVED' }).success,
    ).toBe(false);
    await service.close(owner.id, opportunity.id);
    await expect(
      service.update(owner.id, opportunity.id, { title: 'Closed edit' }),
    ).rejects.toThrow();
  });
  it('prevents self/reversed duplicate connections and unauthorized messages', async () => {
    const a = await member(),
      b = await member(),
      outsider = await member(),
      service = new ConnectionService(ctx);
    await expect(service.request(a.id, a.id)).rejects.toThrow();
    const link = await service.request(a.id, b.id);
    await expect(service.request(b.id, a.id)).rejects.toThrow();
    const accepted = await service.respond(b.id, link.id, 'ACCEPTED');
    const conversation = accepted.conversation!;
    await expect(service.send(outsider.id, conversation.id, 'No access')).rejects.toThrow();
    await service.send(a.id, conversation.id, 'Hello');
    expect(await service.messages(b.id, conversation.id, 0, 20)).toHaveLength(1);
    await service.remove(a.id, link.id);
    await expect(service.send(b.id, conversation.id, 'After removal')).rejects.toThrow();
  });
  it('prevents moderators from approving their own affiliation', async () => {
    const account = await member(false);
    const role = await ctx.prisma.accessRole.upsert({
      where: { code: 'MODERATOR' },
      update: {},
      create: { code: 'MODERATOR' },
    });
    await ctx.prisma.accountRole.create({ data: { accountId: account.id, accessRoleId: role.id } });
    const service = new AffiliationService(ctx),
      aff = await service.create(account.id, { departmentId, kind: 'STUDENT', startYear: 2023 });
    await expect(
      service.review(account.id, aff.verificationRequests[0]!.id, 'APPROVED', 'Own review'),
    ).rejects.toThrow();
  });
  it('enforces report target exclusivity in PostgreSQL itself', async () => {
    const a = await member(),
      b = await member();
    await expect(
      ctx.prisma.report.create({ data: { reporterId: a.id, reason: 'No target' } }),
    ).rejects.toThrow();
    // An unrelated second target ID is enough to fail the XOR check before a valid report is persisted.
    const opportunity = await ctx.prisma.opportunity.create({
      data: {
        authorId: b.id,
        title: 'Test',
        description: 'Test description',
        type: 'INTERNSHIP',
        eligibility: 'Students',
        locationMode: 'REMOTE',
      },
    });
    await expect(
      ctx.prisma.report.create({
        data: {
          reporterId: a.id,
          targetAccountId: b.id,
          targetOpportunityId: opportunity.id,
          reason: 'Two targets',
        },
      }),
    ).rejects.toThrow();
  });
  it('sends verification through Nodemailer to a real local SMTP test server', async () => {
    const messages: string[] = [];
    const smtp = new SMTPServer({
      disabledCommands: ['AUTH', 'STARTTLS'],
      onData(stream, _session, done) {
        let text = '';
        stream.on('data', (chunk) => {
          text += chunk.toString();
        });
        stream.on('end', () => {
          messages.push(text);
          done();
        });
      },
    });
    await new Promise<void>((resolve) => smtp.listen(0, '127.0.0.1', resolve));
    const server = (smtp as unknown as { server: { address(): { port: number } } }).server;
    try {
      const mailer = createMailer({
        ...ctx.config,
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: server.address().port,
      });
      await mailer.sendVerification('member@diu.edu.bd', '123456');
      expect(messages[0]).toContain('123456');
      expect(messages[0]).toContain('member@diu.edu.bd');
    } finally {
      await new Promise<void>((resolve) => smtp.close(() => resolve()));
    }
  });
});
