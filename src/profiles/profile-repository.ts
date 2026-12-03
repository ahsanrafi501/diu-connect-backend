import type { createDatabase } from '../config/database.js';
import type { ProfilePatch } from './profile-validation.js';

export class ProfileRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  findOwn(accountId: string) {
    return this.database.profile.findUnique({ where: { accountId } });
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

export type ProfileAccess = Pick<ProfileRepository, 'findOwn' | 'saveOwn'>;
