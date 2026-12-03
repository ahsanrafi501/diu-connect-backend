import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { ProfilePatch, ProfileSearch } from './profile-validation.js';

function visibleProfiles(viewerId: string): Prisma.ProfileWhereInput {
  return {
    account: { emailVerifiedAt: { not: null } },
    OR: [{ accountId: viewerId }, { visibility: 'MEMBERS' }],
  };
}

export class ProfileRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  findOwn(accountId: string) {
    return this.database.profile.findUnique({ where: { accountId } });
  }

  findVisible(viewerId: string, accountId: string) {
    return this.database.profile.findFirst({ where: { ...visibleProfiles(viewerId), accountId } });
  }

  searchVisible(viewerId: string, { q, page, limit }: ProfileSearch) {
    // Treat user-supplied LIKE wildcards as literal characters in PostgreSQL.
    const contains = q.replace(/[\\%_]/g, (character) => '\\' + character);
    const match = { contains, mode: 'insensitive' as const };
    const search: Prisma.ProfileWhereInput = { OR: [{ displayName: match }, { headline: match }] };
    return this.database.profile.findMany({
      where: { ...visibleProfiles(viewerId), ...(q ? { AND: search } : {}) },
      orderBy: [{ displayName: 'asc' }, { accountId: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async saveOwn(accountId: string, patch: ProfilePatch) {
    const { expectedVersion, skillIds, interestIds, ...fields } = patch;
    if (expectedVersion === 0) {
      if (!fields.displayName) return null;
      const [created] = await this.database.profile.createManyAndReturn({
        data: { ...fields, accountId, displayName: fields.displayName },
        skipDuplicates: true,
      });
      return created ?? null;
    }

    const [updated] = await this.database.profile.updateManyAndReturn({
      where: { accountId, version: expectedVersion },
      data: { ...fields, version: { increment: 1 } },
    });
    return updated ?? null;
  }
}

export type ProfileAccess = Pick<ProfileRepository, 'findOwn' | 'saveOwn' | 'findVisible' | 'searchVisible'>;
