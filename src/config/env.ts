import { createSecretKey } from 'node:crypto';
import { z } from 'zod';
import { universityEmail } from '../shared/validation.js';

function readPort(value: string, name: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer between 1 and 65535.`);
  }
  return port;
}

export type SmtpConfig = {
  host: string;
  port: number;
  from: string;
  secure: boolean;
  requireTls: boolean;
  auth?: { user: string; pass: string };
};

function readSmtpConfig(env: NodeJS.ProcessEnv): SmtpConfig | undefined {
  const host = env.SMTP_HOST?.trim().toLowerCase();
  const from = env.MAIL_FROM?.trim();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASSWORD;
  if (!host && !from && !user && !pass && env.SMTP_PORT === undefined) return undefined;

  if (!host || !from || !z.email().max(254).safeParse(from).success) {
    throw new Error('Configure SMTP_HOST and a valid MAIL_FROM address together.');
  }
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error('Configure SMTP_USER and SMTP_PASSWORD together.');
  }

  const port = readPort(env.SMTP_PORT ?? '587', 'SMTP_PORT');
  const secure = port === 465;
  const auth = user && pass ? { user, pass } : undefined;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const requireTls = !secure && (!isLocal || auth !== undefined || env.NODE_ENV === 'production');
  return { host, port, from, secure, requireTls, auth };
}

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const port = readPort(env.PORT ?? '4000', 'PORT');

  const databaseUrl = env.DATABASE_URL?.trim() || undefined;
  if (databaseUrl) {
    const protocol = URL.parse(databaseUrl)?.protocol;
    if (protocol !== 'postgresql:' && protocol !== 'postgres:') {
      throw new Error('DATABASE_URL must be a PostgreSQL connection URL.');
    }
  }

  const redisUrl = env.REDIS_URL?.trim() || undefined;
  if (redisUrl) {
    const url = URL.parse(redisUrl);
    if (!url?.hostname || (url.protocol !== 'redis:' && url.protocol !== 'rediss:')) {
      throw new Error('REDIS_URL must be a Redis connection URL.');
    }
  }

  const verificationSecret = env.EMAIL_VERIFICATION_SECRET?.trim();
  if (verificationSecret && !/^[a-fA-F0-9]{64}$/.test(verificationSecret)) {
    throw new Error('EMAIL_VERIFICATION_SECRET must be 32 random bytes encoded as 64 hex characters.');
  }
  const verificationKey = verificationSecret
    ? createSecretKey(Buffer.from(verificationSecret, 'hex'))
    : undefined;

  const rawLifetime = env.SESSION_TTL_SECONDS ?? '604800';
  const sessionLifetimeSeconds = Number(rawLifetime);
  if (!/^\d+$/.test(rawLifetime) || sessionLifetimeSeconds < 300 || sessionLifetimeSeconds > 2_592_000) {
    throw new Error('SESSION_TTL_SECONDS must be between 300 and 2592000 seconds.');
  }
  const moderators = new Set<string>();
  for (const entry of (env.MODERATOR_EMAILS ?? '').split(',').filter((value) => value.trim())) {
    const address = universityEmail.safeParse(entry);
    if (!address.success) throw new Error('MODERATOR_EMAILS must contain only valid DIU email addresses.');
    moderators.add(address.data);
  }
  return {
    port, databaseUrl, redisUrl, smtp: readSmtpConfig(env), verificationKey,
    sessionLifetimeSeconds, secureCookie: env.NODE_ENV === 'production', moderators,
  };
}
