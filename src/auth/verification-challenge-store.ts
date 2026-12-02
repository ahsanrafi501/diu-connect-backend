import type { createRedis } from '../config/redis.js';
import { verificationCodeLifetimeSeconds } from './verification-code.js';

const maximumAttempts = 5;

const consumeChallengeScript = `
  local value = redis.call('GET', KEYS[1])
  if not value then return false end

  local challenge = cjson.decode(value)
  if challenge.codeDigest == ARGV[1] then
    redis.call('DEL', KEYS[1])
    return cjson.encode(challenge.registration)
  end

  challenge.attempts = challenge.attempts + 1
  if challenge.attempts >= tonumber(ARGV[2]) then
    redis.call('DEL', KEYS[1])
  else
    redis.call('SET', KEYS[1], cjson.encode(challenge), 'KEEPTTL')
  end
  return false
`;

type PendingRegistration = {
  email: string;
  passwordHash: string;
};

export class VerificationChallengeStore {
  constructor(private readonly redis: ReturnType<typeof createRedis>) {}

  async create(
    challengeId: string,
    codeDigest: string,
    registration: PendingRegistration,
  ): Promise<boolean> {
    const result = await this.redis.set(
      this.key(challengeId),
      JSON.stringify({ codeDigest, registration, attempts: 0 }),
      { condition: 'NX', expiration: { type: 'EX', value: verificationCodeLifetimeSeconds } },
    );
    return result === 'OK';
  }

  async consume(challengeId: string, submittedDigest: string): Promise<PendingRegistration | null> {
    // Checking the code and consuming an attempt must happen in one Redis operation.
    const result = await this.redis.eval(consumeChallengeScript, {
      keys: [this.key(challengeId)],
      arguments: [submittedDigest, String(maximumAttempts)],
    });
    return typeof result === 'string' ? (JSON.parse(result) as PendingRegistration) : null;
  }

  private key(challengeId: string): string {
    return `diu-connect:verification:${challengeId}`;
  }
}
