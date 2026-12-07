import 'dotenv/config';
import { z } from 'zod';
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().url(),
  APP_ORIGIN: z.string().url().default('http://localhost:3000'),
  SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(2592000).default(604800),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('DIU Connect <noreply@diu.edu.bd>'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});
export type Config = z.infer<typeof envSchema>;
export function loadConfig(input: NodeJS.ProcessEnv = process.env): Config {
  const config = envSchema.parse(input);
  if (config.NODE_ENV === 'production' && !config.SMTP_HOST)
    throw new Error('SMTP_HOST is required in production');
  if (config.NODE_ENV === 'production' && !config.APP_ORIGIN.startsWith('https://'))
    throw new Error('Production APP_ORIGIN must use HTTPS');
  return config;
}
