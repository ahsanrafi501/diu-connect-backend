import type { PrismaClient } from '@prisma/client';
export const safeAccountSelect = {
  id: true,
  email: true,
  status: true,
  emailVerifiedAt: true,
  createdAt: true,
} as const;
export class AccountRepository {
  constructor(private readonly db: PrismaClient) {}
  byEmail(email: string) {
    return this.db.account.findUnique({ where: { email } });
  }
  publicById(id: string) {
    return this.db.account.findUnique({ where: { id }, select: safeAccountSelect });
  }
  create(email: string, passwordHash: string) {
    return this.db.account.create({ data: { email, passwordHash }, select: safeAccountSelect });
  }
}
