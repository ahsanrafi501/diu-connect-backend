import { createHmac, randomInt, timingSafeEqual, type KeyObject } from 'node:crypto';

export const verificationCodeLifetimeSeconds = 600;

const verificationCodePattern = /^[0-9]{6}$/;
const digestPattern = /^[a-f0-9]{64}$/;

export function generateVerificationCode(): string {
  return String(randomInt(1_000_000)).padStart(6, '0');
}

export function digestVerificationCode(code: string, challengeId: string, key: KeyObject): string {
  return createHmac('sha256', key)
    .update('diu-connect:email-verification:')
    .update(challengeId)
    .update(':')
    .update(code)
    .digest('hex');
}

export function verifyVerificationCode(
  code: string,
  challengeId: string,
  storedDigest: string,
  key: KeyObject,
): boolean {
  if (!verificationCodePattern.test(code) || !digestPattern.test(storedDigest)) {
    return false;
  }

  const submittedDigest = digestVerificationCode(code, challengeId, key);
  return timingSafeEqual(Buffer.from(submittedDigest, 'hex'), Buffer.from(storedDigest, 'hex'));
}
