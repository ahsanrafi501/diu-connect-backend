import { randomBytes, randomInt, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { AppContext, Session } from '../shared/types.js';
import { AccountRepository } from '../repositories/account.repository.js';
import { AppError, invariant } from '../shared/errors.js';
import { requireActive } from './policy.service.js';
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const sessionKey = (token: string) => `session:${digest(token)}`;
const verificationKey = (email: string, registrationId: string) =>
  `verify:${digest(email)}:${digest(registrationId)}`;
export class AuthService {
  private readonly accounts;
  constructor(private readonly ctx: AppContext) {
    this.accounts = new AccountRepository(ctx.prisma);
  }
  async register(email: string, password: string) {
    const registrationId = randomBytes(32).toString('base64url');
    const account = await this.accounts.byEmail(email);
    if (account?.emailVerifiedAt || (account && account.status !== 'ACTIVE'))
      return {
        message: 'If the account needs verification, a code has been sent.',
        registrationId,
      };
    const throttle = await this.ctx.redis.set(`verify-resend:${digest(email)}`, '1', {
      NX: true,
      EX: 60,
    });
    invariant(
      throttle,
      429,
      'RESEND_LIMIT',
      'Please wait before requesting another verification code',
    );
    const passwordHash = await bcrypt.hash(password, 12);
    await this.issueChallenge(email, passwordHash, registrationId);
    return { message: 'If the account needs verification, a code has been sent.', registrationId };
  }
  private async issueChallenge(email: string, passwordHash: string, registrationId: string) {
    const code = String(randomInt(100000, 1000000));
    await this.ctx.redis.set(
      verificationKey(email, registrationId),
      JSON.stringify({ email, passwordHash, hash: digest(code), attempts: 0 }),
      { EX: 600 },
    );
    try {
      await this.ctx.mailer.sendVerification(email, code);
    } catch {
      await this.ctx.redis.del([
        verificationKey(email, registrationId),
        `verify-resend:${digest(email)}`,
      ]);
      throw new AppError(
        503,
        'EMAIL_UNAVAILABLE',
        'Verification email could not be delivered. Please retry.',
      );
    }
  }
  async sendVerification(email: string, registrationId: string) {
    const message = { message: 'If the account needs verification, a code has been sent.' };
    const account = await this.accounts.byEmail(email);
    if (account?.emailVerifiedAt || (account && account.status !== 'ACTIVE')) return message;
    const raw = await this.ctx.redis.get(verificationKey(email, registrationId));
    if (!raw) return message;
    const pending = JSON.parse(raw) as { passwordHash: string };
    const throttle = await this.ctx.redis.set(`verify-resend:${digest(email)}`, '1', {
      NX: true,
      EX: 60,
    });
    if (!throttle) return message;
    await this.issueChallenge(email, pending.passwordHash, registrationId);
    return message;
  }
  async verifyEmail(email: string, code: string, registrationId: string) {
    // The code and selected password hash are one atomic, single-use registration challenge.
    const result = await this.ctx.redis.eval(
      `local v=redis.call('GET',KEYS[1]); if not v then return '' end; local d=cjson.decode(v); if d.attempts>=5 then redis.call('DEL',KEYS[1]); return '' end; if d.hash~=ARGV[1] then d.attempts=d.attempts+1; redis.call('SET',KEYS[1],cjson.encode(d),'KEEPTTL'); return '' end; redis.call('DEL',KEYS[1]); return v`,
      { keys: [verificationKey(email, registrationId)], arguments: [digest(code)] },
    );
    invariant(
      typeof result === 'string' && result,
      400,
      'INVALID_CODE',
      'Invalid code or expired registration; register again if needed',
    );
    const pending = JSON.parse(result) as { email: string; passwordHash: string };
    invariant(pending.email === email, 400, 'INVALID_CODE', 'Invalid code');
    await this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${email}))`;
      const existing = await tx.account.findUnique({ where: { email } });
      if (!existing)
        await tx.account.create({
          data: { email, passwordHash: pending.passwordHash, emailVerifiedAt: new Date() },
        });
      else if (!existing.emailVerifiedAt && existing.status === 'ACTIVE')
        await tx.account.update({
          where: { id: existing.id },
          data: { passwordHash: pending.passwordHash, emailVerifiedAt: new Date() },
        });
    });
    return { message: 'Email verified. You can now sign in.' };
  }
  async login(email: string, password: string) {
    const account = await this.accounts.byEmail(email);
    const valid = await bcrypt.compare(
      password,
      account?.passwordHash ?? '$2b$12$zLEtTHg6vql3M/PNu4YckuEWKz63yMeAQtVs3IHyGo9NZBzPofmJ.',
    );
    invariant(
      account && valid && account.status === 'ACTIVE' && account.emailVerifiedAt,
      401,
      'INVALID_CREDENTIALS',
      'Invalid credentials or account is not available',
    );
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const session: Session = { accountId: account.id, csrfToken, createdAt: Date.now() };
    await this.ctx.redis.set(sessionKey(token), JSON.stringify(session), {
      EX: this.ctx.config.SESSION_TTL_SECONDS,
    });
    return { token, csrfToken, account: await this.accounts.publicById(account.id) };
  }
  async authenticate(token: string) {
    const raw = await this.ctx.redis.get(sessionKey(token));
    invariant(raw, 401, 'UNAUTHENTICATED', 'Sign in is required');
    const session = JSON.parse(raw) as Session;
    invariant(!(await this.isRevoked(session)), 401, 'SESSION_REVOKED', 'Session was revoked');
    await requireActive(this.ctx.prisma, session.accountId);
    return session;
  }
  async logout(token: string) {
    await this.ctx.redis.del(sessionKey(token));
  }
  async logoutAll(accountId: string) {
    // Account session index is deliberately not used; revocation marker invalidates all prior sessions.
    await this.ctx.redis.set(`session-revoked:${accountId}`, String(Date.now()), {
      EX: this.ctx.config.SESSION_TTL_SECONDS,
    });
  }
  async isRevoked(session: Session) {
    const revoked = await this.ctx.redis.get(`session-revoked:${session.accountId}`);
    return revoked !== null && session.createdAt <= Number(revoked);
  }
}
