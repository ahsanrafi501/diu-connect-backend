import type { PrismaClient } from '@prisma/client';
import { createClient } from 'redis';
import type { Config } from '../config/env.js';
export type Principal = { accountId: string; sessionId?: string; scopes?: string[] };
export interface Mailer {
  sendVerification(email: string, code: string): Promise<void>;
}
export interface AppContext {
  prisma: PrismaClient;
  redis: ReturnType<typeof createClient>;
  config: Config;
  mailer: Mailer;
}
export interface Session {
  accountId: string;
  csrfToken: string;
  createdAt: number;
}
