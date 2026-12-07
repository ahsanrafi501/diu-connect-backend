import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { createRedis } from '../config/redis.js';
import { sessionTokenPattern } from './session-cookie.js';

const loginWindowSeconds = 60;
const maximumLoginAttempts = 10;

const storedSession = z.object({
  accountId: z.uuid(),
  csrfToken: z.string().regex(sessionTokenPattern),
});

const countLoginAttempt = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return count
`;

export function digestSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function sessionKey(digest: string): string {
  return `diu-connect:session:${digest}`;
}

export class SessionStore {
  constructor(
    private readonly redis: ReturnType<typeof createRedis>,
    readonly lifetimeSeconds: number,
  ) {}

  async reserveLoginAttempt(email: string): Promise<boolean> {
    const emailDigest = createHash('sha256').update(email).digest('hex');
    const attempts = await this.redis.eval(countLoginAttempt, {
      keys: [`diu-connect:login-attempts:${emailDigest}`],
      arguments: [String(loginWindowSeconds)],
    });
    return typeof attempts === 'number' && attempts <= maximumLoginAttempts;
  }

  async create(accountId: string): Promise<{ token: string; csrfToken: string }> {
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const saved = await this.redis.set(
      sessionKey(digestSessionToken(token)),
      JSON.stringify({ accountId, csrfToken }),
      { condition: 'NX', expiration: { type: 'EX', value: this.lifetimeSeconds } },
    );
    if (saved !== 'OK') throw new Error('Could not create a session.');
    return { token, csrfToken };
  }

  async find(token: string): Promise<z.infer<typeof storedSession> | null> {
    return this.findByDigest(digestSessionToken(token));
  }

  async findByDigest(digest: string): Promise<z.infer<typeof storedSession> | null> {
    const raw = await this.redis.get(sessionKey(digest));
    if (raw === null) return null;
    try {
      return storedSession.safeParse(JSON.parse(raw)).data ?? null;
    } catch {
      return null;
    }
  }

  async revoke(token: string): Promise<void> {
    await this.redis.del(sessionKey(digestSessionToken(token)));
  }
}
