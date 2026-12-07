import type { PrismaClient, Prisma } from '@prisma/client';
export const profileSelect = {
  accountId: true,
  displayName: true,
  headline: true,
  bio: true,
  availabilityHours: true,
  portfolioUrl: true,
  visibility: true,
  version: true,
  updatedAt: true,
  skills: { select: { skill: { select: { id: true, name: true } } } },
  interests: { select: { interest: { select: { id: true, name: true } } } },
  account: {
    select: {
      affiliations: {
        select: {
          id: true,
          kind: true,
          startYear: true,
          endYear: true,
          department: { select: { code: true, name: true } },
          verificationRequests: {
            where: { status: 'APPROVED', revokedAt: null },
            select: { id: true },
          },
        },
      },
    },
  },
} as const;
export class ProfileRepository {
  constructor(private readonly db: PrismaClient) {}
  find(where: Prisma.ProfileWhereInput) {
    return this.db.profile.findFirst({ where, select: profileSelect });
  }
  list(where: Prisma.ProfileWhereInput, skip: number, take: number) {
    return this.db.profile.findMany({
      where,
      select: profileSelect,
      skip,
      take,
      orderBy: [{ displayName: 'asc' }, { accountId: 'asc' }],
    });
  }
}
