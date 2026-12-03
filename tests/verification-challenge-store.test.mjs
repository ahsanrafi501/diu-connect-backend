import assert from 'node:assert/strict';
import { createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { VerificationChallengeStore } from '../dist/auth/verification-challenge-store.js';
import { digestVerificationCode } from '../dist/auth/verification-code.js';
import { createRedis } from '../dist/config/redis.js';

const redisUrl = process.env.REDIS_TEST_URL;

test('verification challenges expire, limit attempts and are single-use', { skip: !redisUrl, timeout: 10_000 }, async (t) => {
  const redis = createRedis(redisUrl);
  const store = new VerificationChallengeStore(redis);
  const key = createSecretKey(randomBytes(32));
  const registration = { email: 'student@diu.edu.bd', passwordHash: 'test-password-hash' };
  const challengeIds = [];

  t.after(async () => {
    if (redis.isReady && challengeIds.length > 0) {
      await redis.del(challengeIds.map((id) => `diu-connect:verification:${id}`));
    }
    if (redis.isOpen) redis.destroy();
  });

  await redis.connect();

  async function issueChallenge() {
    const id = randomUUID();
    challengeIds.push(id);
    const digest = digestVerificationCode('001234', id, key);
    assert.equal(await store.create(id, digest, registration), true);
    return { id, digest, redisKey: `diu-connect:verification:${id}` };
  }

  await t.test('a duplicate cannot replace an active challenge', async () => {
    const { id, digest, redisKey } = await issueChallenge();
    const ttl = await redis.pTTL(redisKey);
    assert.ok(ttl > 0 && ttl <= 600_000);
    const otherDigest = digestVerificationCode('001235', id, key);
    assert.equal(await store.create(id, otherDigest, registration), false);
    assert.deepEqual(await store.consume(id, digest, registration.email), registration);
  });

  await t.test('incorrect codes retain the expiry and the fifth attempt removes the challenge', async () => {
    const { id, digest, redisKey } = await issueChallenge();
    await redis.pExpire(redisKey, 30_000);
    const wrongDigest = digestVerificationCode('111111', id, key);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      assert.equal(await store.consume(id, wrongDigest, registration.email), null);
      const ttl = await redis.pTTL(redisKey);
      assert.ok(ttl > 0 && ttl <= 30_000);
    }
    assert.equal(await store.consume(id, wrongDigest, registration.email), null);
    assert.equal(await store.consume(id, digest, registration.email), null);
    assert.equal(await redis.exists(redisKey), 0);
  });

  await t.test('an expired challenge rejects the correct code', async () => {
    const { id, digest, redisKey } = await issueChallenge();
    await redis.pExpire(redisKey, 1);
    await delay(20);
    assert.equal(await store.consume(id, digest, registration.email), null);
  });

  await t.test('only one caller can consume a correct code', async () => {
    const { id, digest } = await issueChallenge();
    const results = await Promise.all([store.consume(id, digest, registration.email), store.consume(id, digest, registration.email)]);
    assert.equal(results.filter((result) => result === null).length, 1);
    assert.deepEqual(results.find((result) => result !== null), registration);
  });
});
