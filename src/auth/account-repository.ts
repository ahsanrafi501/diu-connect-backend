import type { createDatabase } from '../config/database.js';
import type { PendingRegistration } from './verification-challenge-store.js';

export class AccountRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  findCredentials(email: string) {
    return this.database.account.findUnique({
      where: { email },
      select: { id: true, email: true, passwordHash: true, emailVerifiedAt: true, status: true },
    });
  }

  findVerifiedAccount(id: string) {
    return this.database.account.findUnique({
      where: { id, status: 'ACTIVE', emailVerifiedAt: { not: null } },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
  }

  async hasVerifiedAccount(email: string): Promise<boolean> {
    const account = await this.database.account.findUnique({
      where: { email },
      select: { emailVerifiedAt: true },
    });
    return Boolean(account?.emailVerifiedAt);
  }

  async verifyAccount({ email, passwordHash }: PendingRegistration): Promise<boolean> {
    const emailVerifiedAt = new Date();
    return this.database.$transaction(async (tx) => {
      const created = await tx.account.createMany({
        data: { email, passwordHash, emailVerifiedAt },
        skipDuplicates: true,
      });
      if (created.count === 1) return true;

      const updated = await tx.account.updateMany({
        where: { email, status: 'ACTIVE', emailVerifiedAt: null },
        data: { passwordHash, emailVerifiedAt },
      });
      return updated.count === 1;
    });
  }
}
