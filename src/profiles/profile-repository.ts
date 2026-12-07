import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { ProfilePatch, ProfileSearch } from './profile-validation.js';
import { visibleProfiles } from './profile-visibility.js';

const profileTags = {
  skills: { select: { skill: true }, orderBy: { skill: { name: 'asc' } } },
  interests: { select: { interest: true }, orderBy: { interest: { name: 'asc' } } },
  account: { select: { affiliations: {
    where: { verificationRequests: { some: { status: 'APPROVED' } } },
    select: {
      id: true, kind: true, startYear: true, endYear: true,
      department: { select: { code: true, name: true } },
      verificationRequests: { where: { status: 'APPROVED' }, select: { id: true } },
    },
  } } },
} satisfies Prisma.ProfileInclude;

export class UnknownProfileTagError extends Error {}

export class ProfileRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  findOwn(accountId: string) {
    return this.database.profile.findUnique({ where: { accountId }, include: profileTags });
  }

  findVisible(viewerId: string, accountId: string) {
    return this.database.profile.findFirst({
      where: { ...visibleProfiles(viewerId), accountId },
      include: profileTags,
    });
  }

  searchVisible(viewerId: string, { q, page, limit }: ProfileSearch) {
    // Treat user-supplied LIKE wildcards as literal characters in PostgreSQL.
    const contains = q.replace(/[\\%_]/g, (character) => '\\' + character);
    const match = { contains, mode: 'insensitive' as const };
    const search: Prisma.ProfileWhereInput = {
      OR: [
        { displayName: match },
        { headline: match },
        { skills: { some: { skill: { name: match } } } },
        { interests: { some: { interest: { name: match } } } },
      ],
    };
    return this.database.profile.findMany({
      where: { ...visibleProfiles(viewerId), ...(q ? { AND: search } : {}) },
      orderBy: [{ displayName: 'asc' }, { accountId: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
      include: profileTags,
    });
  }

  async catalog() {
    const [skills, interests, departments] = await Promise.all([
      this.database.skill.findMany({ orderBy: { name: 'asc' } }),
      this.database.interest.findMany({ orderBy: { name: 'asc' } }),
      this.database.department.findMany({ orderBy: { name: 'asc' } }),
    ]);
    return { departments, skills, interests };
  }

  async saveOwn(accountId: string, patch: ProfilePatch) {
    const { expectedVersion, skillIds, interestIds, ...fields } = patch;
    return this.database.$transaction(async (tx) => {
      // The version check and both tag replacements commit together.
      let written: { count: number };
      if (expectedVersion === 0) {
        if (!fields.displayName) return null;
        written = await tx.profile.createMany({
          data: { ...fields, accountId, displayName: fields.displayName },
          skipDuplicates: true,
        });
      } else {
        written = await tx.profile.updateMany({
          where: { accountId, version: expectedVersion },
          data: { ...fields, version: { increment: 1 } },
        });
      }
      if (written.count !== 1) return null;

      if (skillIds !== undefined) {
        const valid = await tx.skill.count({ where: { id: { in: skillIds } } });
        if (valid !== skillIds.length) throw new UnknownProfileTagError('Choose skills from the catalog.');
        await tx.profileSkill.deleteMany({ where: { accountId } });
        if (skillIds.length > 0) {
          await tx.profileSkill.createMany({ data: skillIds.map((skillId) => ({ accountId, skillId })) });
        }
      }
      if (interestIds !== undefined) {
        const valid = await tx.interest.count({ where: { id: { in: interestIds } } });
        if (valid !== interestIds.length) throw new UnknownProfileTagError('Choose interests from the catalog.');
        await tx.profileInterest.deleteMany({ where: { accountId } });
        if (interestIds.length > 0) {
          await tx.profileInterest.createMany({ data: interestIds.map((interestId) => ({ accountId, interestId })) });
        }
      }

      return tx.profile.findUniqueOrThrow({ where: { accountId }, include: profileTags });
    });
  }
}

export type ProfileAccess = Pick<ProfileRepository, 'findOwn' | 'saveOwn' | 'findVisible' | 'searchVisible' | 'catalog'>;
