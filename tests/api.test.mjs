import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { app } from '../dist/app.js';

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (!server?.listening) return;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test('health reports that the HTTP server is responding', async () => {
  const response = await fetch(baseUrl + '/health');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('unknown routes return a JSON error', async () => {
  const response = await fetch(baseUrl + '/missing');
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'NOT_FOUND');
});

test('registration validates its body and reports unavailable dependencies safely', async () => {
  for (const [email, status, code] of [
    ['student@example.com', 400, 'INVALID_REGISTRATION'],
    ['student@diu.edu.bd', 503, 'REGISTRATION_UNAVAILABLE'],
  ]) {
    const response = await fetch(baseUrl + '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'a valid test password' }),
    });
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  }
});

test('email verification validates its registration ID and exact code format', async () => {
  const validId = '019df3c9-ee12-4e9f-8a60-f5bd5ab3fd59';
  for (const [registrationId, code, status, errorCode] of [
    ['invalid', '001234', 400, 'INVALID_VERIFICATION'],
    [validId, '1234', 400, 'INVALID_VERIFICATION'],
    [validId, '001234', 503, 'VERIFICATION_UNAVAILABLE'],
  ]) {
    const response = await fetch(baseUrl + '/api/v1/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@diu.edu.bd', registrationId, code }),
    });
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, errorCode);
  }
});

for (const [label, body, status, code] of [
  ['malformed JSON', '{"incomplete":', 400, 'INVALID_JSON'],
  ['oversized JSON', JSON.stringify({ text: 'x'.repeat(65536) }), 413, 'PAYLOAD_TOO_LARGE'],
]) {
  test(label + ' is rejected before route handling', async () => {
    const response = await fetch(baseUrl + '/missing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  });
}
