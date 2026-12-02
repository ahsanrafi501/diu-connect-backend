import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SMTPServer } from 'smtp-server';
import { createVerificationMailer } from '../dist/auth/verification-mailer.js';
import { readConfig } from '../dist/config/env.js';

test('verification mail delivers the exact code to a DIU recipient through SMTP', { timeout: 5_000 }, async (t) => {
  const messages = [];
  const smtp = new SMTPServer({
    disabledCommands: ['AUTH', 'STARTTLS'],
    onData(stream, session, callback) {
      const chunks = [];
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.once('error', callback);
      stream.once('end', () => {
        messages.push({ envelope: session.envelope, body: Buffer.concat(chunks).toString('utf8') });
        callback();
      });
    },
  });
  await new Promise((resolve, reject) => {
    smtp.once('error', reject);
    smtp.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve) => smtp.close(resolve)));

  const { smtp: config } = readConfig({
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtp.server.address().port),
    MAIL_FROM: 'no-reply@diu.edu.bd',
  });
  const mailer = createVerificationMailer(config);
  await mailer.sendVerificationCode('STUDENT@DIU.EDU.BD', '001234');
  await assert.rejects(mailer.sendVerificationCode('student@example.com', '001234'));
  assert.equal(messages.length, 1);
  const [message] = messages;
  assert.equal(message.envelope.mailFrom.address, 'no-reply@diu.edu.bd');
  assert.deepEqual(message.envelope.rcptTo.map((recipient) => recipient.address), ['student@diu.edu.bd']);
  assert.match(message.body, /Subject: Verify your DIU Connect email/);
  assert.match(message.body, /verification code is 001234\./);
  assert.match(message.body, /expires in 10 minutes\./);
});
