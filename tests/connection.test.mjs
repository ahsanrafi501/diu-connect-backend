import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../dist/app.js';

test('connection writes require a session, CSRF protection and valid participant IDs', async (t) => {
  const viewerId = randomUUID();
  const recipientId = randomUUID();
  const connectionId = randomUUID();
  const conversationId = randomUUID();
  const sessionToken = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('base64url');
  const calls = [];
  const app = createApp(undefined, undefined, undefined, {
    login: async () => ({ status: 'invalid' }),
    sessionLifetimeSeconds: 300,
    secureCookie: false,
    sessions: {
      current: async (token) => token === sessionToken ? { account: { id: viewerId }, csrfToken } : null,
      logout: async () => 'invalid_session',
    },
  }, undefined, {
    list: async () => [],
    async request(requester, recipient) {
      calls.push(['request', requester, recipient]);
      return { id: connectionId, status: 'PENDING' };
    },
    async respond(id, member, decision) {
      calls.push(['respond', id, member, decision]);
      return null;
    },
    async remove(id, member) {
      calls.push(['remove', id, member]);
      return true;
    },
  }, {
    async list(id, viewer) {
      calls.push(['listMessages', id, viewer]);
      return null;
    },
    async send(id, sender, body) {
      calls.push(['sendMessage', id, sender, body]);
      return { id: randomUUID(), conversationId: id, senderId: sender, body };
    },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/v1/connections`;
  const cookie = { Cookie: 'diu_session=' + sessionToken };
  const signed = { ...cookie, 'X-CSRF-Token': csrfToken };
  const post = (body, target = url, headers = signed) => fetch(target, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  assert.equal((await fetch(url)).status, 401);
  assert.equal((await post({ recipientId }, url, cookie)).status, 403);
  assert.equal((await post({ recipientId: viewerId })).status, 400);
  assert.equal((await post({ recipientId: 'invalid' })).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await post({ recipientId: recipientId.toUpperCase() })).status, 201);
  const responseUrl = url + '/' + connectionId + '/response';
  assert.equal((await post({ decision: 'PENDING' }, responseUrl)).status, 400);
  assert.equal((await post({ decision: 'ACCEPTED' }, responseUrl)).status, 404);
  assert.equal((await fetch(url + '/' + connectionId, { method: 'DELETE', headers: signed })).status, 200);
  assert.deepEqual(calls, [
    ['request', viewerId, recipientId],
    ['respond', connectionId, viewerId, 'ACCEPTED'],
    ['remove', connectionId, viewerId],
  ]);

  await t.test('message reads obscure inaccessible conversations and writes validate the body', async () => {
    const messageUrl = url.replace('/connections', '/conversations/' + conversationId + '/messages');
    assert.equal((await fetch(messageUrl)).status, 401);
    const hidden = await fetch(messageUrl, { headers: cookie });
    assert.equal(hidden.status, 404);
    assert.equal((await hidden.json()).error.code, 'CONVERSATION_NOT_FOUND');
    assert.equal((await post({ body: 'hello' }, messageUrl, cookie)).status, 403);
    assert.equal((await post({ body: '  ' }, messageUrl)).status, 400);
    assert.equal((await post({ body: 'hello', senderId: recipientId }, messageUrl)).status, 400);
    const sent = await post({ body: '  hello  ' }, messageUrl);
    assert.equal(sent.status, 201);
    assert.equal((await sent.json()).data.body, 'hello');
    assert.deepEqual(calls.slice(3), [
      ['listMessages', conversationId, viewerId],
      ['sendMessage', conversationId, viewerId, 'hello'],
    ]);
  });
});
