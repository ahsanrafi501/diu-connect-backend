import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../dist/app.js';

test('profile writes use the signed-in account and enforce CSRF and field validation', async (t) => {
  const accountId = randomUUID();
  const sessionToken = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('base64url');
  const data = { displayName: 'DIU Student', visibility: 'PRIVATE', expectedVersion: 0 };
  const writes = [];
  const app = createApp(undefined, undefined, undefined, {
    login: async () => ({ status: 'invalid' }),
    sessionLifetimeSeconds: 300,
    secureCookie: false,
    sessions: {
      current: async (token) => token === sessionToken ? { account: { id: accountId }, csrfToken } : null,
      logout: async () => 'invalid_session',
    },
  }, {
    async findOwn(id) {
      assert.equal(id, accountId);
      return null;
    },
    async saveOwn(id, patch) {
      writes.push({ id, patch });
      if (patch.expectedVersion !== 0) return null;
      return { accountId: id, displayName: patch.displayName, visibility: patch.visibility, version: 1 };
    },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const endpoint = `http://127.0.0.1:${server.address().port}/api/v1/profiles/me`;
  const cookie = { Cookie: 'diu_session=' + sessionToken };
  const patch = (body, headers = {}) => fetch(endpoint, {
    method: 'PATCH',
    headers: { ...cookie, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const signed = { 'X-CSRF-Token': csrfToken };

  assert.equal((await fetch(endpoint)).status, 401);
  assert.deepEqual(await (await fetch(endpoint, { headers: cookie })).json(), { data: null });
  assert.equal((await patch(data)).status, 403);
  assert.equal((await patch({ ...data, accountId: randomUUID() }, signed)).status, 400);
  assert.equal((await patch({ ...data, portfolioUrl: 'javascript:alert(1)' }, signed)).status, 400);
  assert.equal((await patch({ ...data, availabilityHours: 169 }, signed)).status, 400);
  assert.equal((await patch({ expectedVersion: 0, bio: 'Missing display name' }, signed)).status, 400);
  assert.equal(writes.length, 0);

  const reply = await patch(data, signed);
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await reply.json(), {
    data: { accountId, displayName: data.displayName, visibility: data.visibility, version: 1,
      skills: [], interests: [], account: { affiliations: [] } },
  });
  assert.deepEqual(writes, [{ id: accountId, patch: data }]);
  const stale = await patch({ headline: 'Old edit', expectedVersion: 1 }, signed);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error.code, 'STALE_PROFILE');
});
