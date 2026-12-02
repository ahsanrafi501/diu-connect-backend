import assert from 'node:assert/strict';
import { createSecretKey, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import {
  digestVerificationCode,
  generateVerificationCode,
  verifyVerificationCode,
} from '../dist/auth/verification-code.js';

test('verification codes contain exactly six decimal digits', () => {
  assert.match(generateVerificationCode(), /^[0-9]{6}$/);
});

test('only the correct code, challenge and key verify a stored digest', () => {
  const key = createSecretKey(randomBytes(32));
  const otherKey = createSecretKey(randomBytes(32));
  const digest = digestVerificationCode('001234', 'challenge-1', key);

  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(verifyVerificationCode('001234', 'challenge-1', digest, key), true);
  assert.equal(verifyVerificationCode('001235', 'challenge-1', digest, key), false);
  assert.equal(verifyVerificationCode('001234', 'challenge-2', digest, key), false);
  assert.equal(verifyVerificationCode('001234', 'challenge-1', digest, otherKey), false);
  assert.equal(verifyVerificationCode('1234', 'challenge-1', digest, key), false);
  assert.equal(verifyVerificationCode('001234', 'challenge-1', 'bad-digest', key), false);
});
