import { randomUUID } from 'node:crypto';
import type { createRedis } from '../config/redis.js';
import { profilePatch, type ProfilePatch } from '../profiles/profile-validation.js';

const expiresIn = 5 * 60;

function proposalKey(sessionDigest: string, id: string): string {
  return `diu-connect:mcp-profile-change:${sessionDigest}:${id}`;
}

export class ProfileChangeStore {
  constructor(private readonly redis: ReturnType<typeof createRedis>) {}

  async create(sessionDigest: string, changes: ProfilePatch) {
    const id = randomUUID();
    const saved = await this.redis.set(proposalKey(sessionDigest, id), JSON.stringify(changes), {
      condition: 'NX', expiration: { type: 'EX', value: expiresIn },
    });
    if (saved !== 'OK') throw new Error('Could not store the profile proposal.');
    return { id, expiresIn };
  }

  async read(sessionDigest: string, id: string, consume = false): Promise<ProfilePatch | null> {
    const key = proposalKey(sessionDigest, id);
    const value = consume ? await this.redis.getDel(key) : await this.redis.get(key);
    return value === null ? null : profilePatch.parse(JSON.parse(value));
  }
}
