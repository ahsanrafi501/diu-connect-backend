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

  async issue(sessionToken: string, allowProfileChanges: boolean) {
    const accessToken = randomBytes(32).toString('base64url');
    const digest = digestSessionToken(sessionToken);
    // The original plain digest grants read access only.
    const value = allowProfileChanges ? `profile-change:${digest}` : digest;
    const saved = await this.redis.set(tokenKey(accessToken), value, {
      condition: 'NX', expiration: { type: 'EX', value: expiresIn },
    });
    if (saved !== 'OK') throw new Error('Could not issue an MCP token.');
    return { accessToken, tokenType: 'Bearer', expiresIn, allowProfileChanges };
  }

  async findSession(accessToken: string) {
    const value = await this.redis.get(tokenKey(accessToken));
    const match = /^(profile-change:)?([a-f0-9]{64})$/.exec(value ?? '');
    const sessionDigest = match?.[2];
    if (!sessionDigest) return null;
    const session = await this.sessions.findByDigest(sessionDigest);
    return session ? { accountId: session.accountId, sessionDigest, allowProfileChanges: Boolean(match[1]) } : null;
  }
}
