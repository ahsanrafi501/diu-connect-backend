import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../dist/app.js';
import { createLoginService } from '../dist/auth/login-service.js';
import { hashPassword } from '../dist/auth/password.js';
import { SessionStore } from '../dist/auth/session-store.js';
import { createRedis } from '../dist/config/redis.js';

test('login checks verified credentials and puts only the session token in a protected cookie', {
  skip: !process.env.REDIS_TEST_URL,
  timeout: 10_000,
}, async (t) => {
  const redis = createRedis(process.env.REDIS_TEST_URL);
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const email = `verified-${randomUUID()}@diu.edu.bd`;
  const pending = `pending-${randomUUID()}@diu.edu.bd`;
  const unknown = `unknown-${randomUUID()}@diu.edu.bd`;
  const keys = [email, pending, unknown].map((address) => 'diu-connect:login-attempts:' + digest(address));
  t.after(async () => {
    try {
      if (redis.isReady) await redis.del(keys);
    } finally {
      if (redis.isOpen) redis.destroy();
    }
  });
  await redis.connect();

  const accountId = randomUUID();
  const password = 'a local login test password';
  const passwordHash = await hashPassword(password);
  const emailVerifiedAt = new Date();
  const sessions = new SessionStore(redis, 300);
  const login = createLoginService({
    async findCredentials(address) {
      if (address === unknown) return null;
      return {
        id: accountId, email: address, passwordHash,
        emailVerifiedAt: address === pending ? null : emailVerifiedAt,
      };
    },
  }, sessions);
  const server = createApp(undefined, undefined, undefined, {
    login, sessionLifetimeSeconds: sessions.lifetimeSeconds, secureCookie: true,
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const endpoint = `http://127.0.0.1:${server.address().port}/api/v1/auth/login`;
  const post = (address, submitted = password) => fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: address, password: submitted }),
  });

  for (const response of await Promise.all([
    post(unknown), post(pending), post(email, 'incorrect password'),
  ])) {
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'INVALID_CREDENTIALS');
    assert.equal(response.headers.get('set-cookie'), null);
  }

  const response = await post(email.toUpperCase());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const cookie = response.headers.get('set-cookie');
  const token = cookie.match(/^diu_session=([A-Za-z0-9_-]{43});/)[1];
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=300', 'Path=/']) {
    assert.ok(cookie.includes(attribute), attribute);
  }
  const { data } = await response.json();
  assert.deepEqual(data.account, { id: accountId, email, emailVerifiedAt: emailVerifiedAt.toISOString() });
  assert.equal(JSON.stringify(data).includes(token), false);
  const sessionKey = 'diu-connect:session:' + digest(token);
  keys.push(sessionKey);
  assert.deepEqual(JSON.parse(await redis.get(sessionKey)), { accountId, csrfToken: data.csrfToken });
  assert.ok((await redis.ttl(sessionKey)) > 0);

  const remaining = await Promise.all(Array.from({ length: 8 }, () => sessions.reserveLoginAttempt(email)));
  assert.ok(remaining.every(Boolean));
  assert.equal((await post(email)).status, 429);
});
