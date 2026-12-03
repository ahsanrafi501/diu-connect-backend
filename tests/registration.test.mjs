import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../dist/app.js';
import { createEmailVerificationService } from '../dist/auth/email-verification-service.js';
import { verifyPassword } from '../dist/auth/password.js';
import { createRegistrationService } from '../dist/auth/registration-service.js';
import { VerificationChallengeStore } from '../dist/auth/verification-challenge-store.js';
import { readConfig } from '../dist/config/env.js';
import { createRedis } from '../dist/config/redis.js';

test('registration delivers a code once per cooldown and verification consumes it once', {
  skip: !process.env.REDIS_TEST_URL,
  timeout: 10_000,
}, async (t) => {
  const redis = createRedis(process.env.REDIS_TEST_URL);
  t.after(() => {
    if (redis.isOpen) redis.destroy();
  });
  await redis.connect();
  const store = new VerificationChallengeStore(redis);
  const { verificationKey } = readConfig({ EMAIL_VERIFICATION_SECRET: randomBytes(32).toString('hex') });
  const email = `pending-${randomUUID()}@diu.edu.bd`;
  const existingEmail = `verified-${randomUUID()}@diu.edu.bd`;
  const failureEmail = `failed-${randomUUID()}@diu.edu.bd`;
  const password = 'registration test password';
  const sent = [];
  const saved = [];
  const challengeKeys = [];
  const cooldownKeys = [email, existingEmail, failureEmail].map((address) =>
    'diu-connect:registration-cooldown:' + createHash('sha256').update(address).digest('hex'),
  );
  const register = createRegistrationService({
    challenges: {
      reserveRegistration: (address) => store.reserveRegistration(address),
      async create(id, digest, registration) {
        challengeKeys.push('diu-connect:verification:' + id);
        return store.create(id, digest, registration);
      },
      discard: (id) => store.discard(id),
    },
    verificationKey,
    hasVerifiedAccount: async (address) => address === existingEmail,
    async sendVerificationCode(address, code) {
      if (address === failureEmail) throw new Error('Fixture SMTP failure');
      sent.push({ address, code });
    },
  });
  const verifyEmail = createEmailVerificationService({
    challenges: store,
    verificationKey,
    accounts: {
      async verifyAccount(registration) {
        saved.push(registration);
        return true;
      },
    },
  });
  const server = createApp(undefined, register, verifyEmail).listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });
  await once(server, 'listening');
  const endpoint = `http://127.0.0.1:${server.address().port}/api/v1/auth`;
  const postJson = (path, body) => fetch(endpoint + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const post = (address) => postJson('/register', { email: address, password });

  try {
    const responses = await Promise.all([post(email.toUpperCase()), post(email)]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [202, 429]);
    const accepted = await responses.find((response) => response.status === 202).json();
    assert.deepEqual(Object.keys(accepted.data).sort(), ['message', 'registrationId']);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].address, email);
    assert.match(sent[0].code, /^\d{6}$/);
    const proof = { email, registrationId: accepted.data.registrationId, code: sent[0].code };
    const wrongCode = proof.code === '111111' ? '222222' : '111111';
    const badCode = await postJson('/verify-email', { ...proof, code: wrongCode });
    assert.equal(badCode.status, 400);
    assert.equal((await badCode.json()).error.code, 'INVALID_CODE');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrongEmail = await postJson('/verify-email', { ...proof, email: existingEmail });
      assert.equal(wrongEmail.status, 400);
    }
    assert.equal(saved.length, 0);

    const verification = await Promise.all([
      postJson('/verify-email', { ...proof, email: email.toUpperCase() }),
      postJson('/verify-email', proof),
    ]);
    assert.deepEqual(verification.map((response) => response.status).sort(), [200, 400]);
    assert.equal(saved.length, 1);
    const [registration] = saved;
    assert.equal(registration.email, email);
    assert.notEqual(registration.passwordHash, password);
    assert.equal(await verifyPassword(password, registration.passwordHash), true);

    const alreadyVerified = await post(existingEmail);
    assert.equal(alreadyVerified.status, 202);
    assert.equal((await alreadyVerified.json()).data.message, accepted.data.message);
    assert.equal(sent.length, 1);

    const failed = await post(failureEmail);
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).error.code, 'REGISTRATION_UNAVAILABLE');
    assert.equal(challengeKeys.length, 2);
    assert.equal(await redis.exists(challengeKeys[1]), 0);
  } finally {
    await redis.del([...challengeKeys, ...cooldownKeys]);
  }
});
