import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../dist/config/env.js';

test('port defaults to 4000 and accepts an explicit decimal port', () => {
  assert.equal(readConfig({}).port, 4000);
  assert.equal(readConfig({ PORT: '8080' }).port, 8080);
});

test('invalid port settings fail before the server starts', () => {
  for (const PORT of ['', '0', '65536', '1.5', '0x10', ' 4000', 'abc']) {
    assert.throws(() => readConfig({ PORT }), /PORT must be an integer/, PORT);
  }
});

test('SMTP configuration supports local capture and requires TLS on remote relays', () => {
  const local = { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', MAIL_FROM: 'no-reply@diu.edu.bd' };
  assert.equal(readConfig({}).smtp, undefined);
  assert.equal(readConfig(local).smtp.requireTls, false);
  assert.equal(readConfig({ ...local, NODE_ENV: 'production' }).smtp.requireTls, true);
  const { SMTP_PORT, ...base } = local;
  const remote = readConfig({ ...base, SMTP_HOST: 'mail.example.com' }).smtp;
  assert.equal(remote.port, 587);
  assert.equal(remote.requireTls, true);
  const secure = readConfig({ ...local, SMTP_PORT: '465' }).smtp;
  assert.equal(secure.secure, true);
  assert.equal(secure.requireTls, false);
  assert.throws(() => readConfig({ SMTP_HOST: 'mail.example.com' }), /MAIL_FROM/);
  assert.throws(() => readConfig({ ...local, SMTP_USER: 'user' }), /SMTP_PASSWORD/);
  assert.throws(() => readConfig({ ...local, SMTP_PORT: '0' }), /SMTP_PORT/);
});
