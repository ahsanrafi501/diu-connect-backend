import { createHash, randomBytes } from 'node:crypto';
import type { createRedis } from '../config/redis.js';

const loginWindowSeconds = 60;
const maximumLoginAttempts = 10;

const countLoginAttempt = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return count
`;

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
    const tokenDigest = createHash('sha256').update(token).digest('hex');
    const csrfToken = randomBytes(32).toString('base64url');
    const saved = await this.redis.set(
      `diu-connect:session:${tokenDigest}`,
      JSON.stringify({ accountId, csrfToken }),
      { condition: 'NX', expiration: { type: 'EX', value: this.lifetimeSeconds } },
    );
    if (saved !== 'OK') throw new Error('Could not create a session.');
    return { token, csrfToken };
  }
}
