import { createHash, randomBytes } from 'node:crypto';
import { digestSessionToken, type SessionStore } from '../auth/session-store.js';
import type { createRedis } from '../config/redis.js';

const expiresIn = 15 * 60;

function tokenKey(token: string): string {
  const digest = createHash('sha256').update(token).digest('hex');
  return `diu-connect:mcp-token:${digest}`;
}

export class McpTokenStore {
  constructor(
    private readonly redis: ReturnType<typeof createRedis>,
    private readonly sessions: Pick<SessionStore, 'findByDigest'>,
  ) {}

  async issue(sessionToken: string) {
    const accessToken = randomBytes(32).toString('base64url');
    const saved = await this.redis.set(tokenKey(accessToken), digestSessionToken(sessionToken), {
      condition: 'NX', expiration: { type: 'EX', value: expiresIn },
    });
    if (saved !== 'OK') throw new Error('Could not issue an MCP token.');
    return { accessToken, tokenType: 'Bearer', expiresIn };
  }

  async findAccountId(accessToken: string): Promise<string | null> {
    const sessionDigest = await this.redis.get(tokenKey(accessToken));
    if (!sessionDigest) return null;
    const session = await this.sessions.findByDigest(sessionDigest);
    return session?.accountId ?? null;
  }
}
