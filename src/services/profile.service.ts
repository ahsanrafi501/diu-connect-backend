import type { AppContext } from '../shared/types.js';
import type { ProfilePatch } from '../shared/validation.js';
import { pagination, pageQuery } from '../shared/validation.js';
import type { z } from 'zod';
import { invariant } from '../shared/errors.js';
import { ProfileRepository, profileSelect } from '../repositories/profile.repository.js';
import { requireActive, requireParticipant, visibleProfileWhere } from './policy.service.js';
export class ProfileService {
  private readonly repository;
  constructor(private readonly ctx: AppContext) {
    this.repository = new ProfileRepository(ctx.prisma);
  }
  async own(accountId: string) {
    await requireActive(this.ctx.prisma, accountId);
    return this.repository.find({ accountId });
  }
  async get(viewerId: string, accountId: string) {
    if (viewerId === accountId) return this.own(viewerId);
    await requireParticipant(this.ctx.prisma, viewerId);
    const result = await this.repository.find({
      AND: [{ accountId }, visibleProfileWhere(viewerId)],
    });
    invariant(result, 404, 'PROFILE_NOT_FOUND', 'Profile not found');
    return result;
  }
  async search(accountId: string, query: z.infer<typeof pageQuery>) {
    await requireParticipant(this.ctx.prisma, accountId);
    const { skip, take } = pagination(query);
    return this.repository.list(
      {
        AND: [
          visibleProfileWhere(accountId),
          ...(query.q
            ? [
                {
                  OR: [
                    { displayName: { contains: query.q, mode: 'insensitive' as const } },
                    { headline: { contains: query.q, mode: 'insensitive' as const } },
                    {
                      skills: {
                        some: {
                          skill: { name: { contains: query.q, mode: 'insensitive' as const } },
                        },
                      },
                    },
                    {
                      interests: {
                        some: {
                          interest: { name: { contains: query.q, mode: 'insensitive' as const } },
                        },
                      },
                    },
                  ],
                },
              ]
            : []),
        ],
      },
      skip,
      take,
    );
  }
  async updateOwn(accountId: string, input: ProfilePatch) {
    await requireActive(this.ctx.prisma, accountId);
    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Account" WHERE id = ${accountId}::uuid FOR UPDATE`;
      const old = await tx.profile.findUnique({ where: { accountId } });
      invariant(
        input.expectedVersion === undefined || input.expectedVersion === (old?.version ?? 0),
        409,
        'PROFILE_CONFLICT',
        'Profile changed; reload before updating',
      );
      invariant(
        old || input.displayName,
        400,
        'DISPLAY_NAME_REQUIRED',
        'Display name is required when creating a profile',
      );
      const { skillIds, interestIds, expectedVersion, ...fields } = input;
      const uniqueSkills = skillIds ? [...new Set(skillIds)] : undefined;
      const uniqueInterests = interestIds ? [...new Set(interestIds)] : undefined;
      if (uniqueSkills)
        invariant(
          (await tx.skill.count({ where: { id: { in: uniqueSkills } } })) === uniqueSkills.length,
          400,
          'INVALID_SKILL',
          'Unknown skill',
        );
      if (uniqueInterests)
        invariant(
          (await tx.interest.count({ where: { id: { in: uniqueInterests } } })) ===
            uniqueInterests.length,
          400,
          'INVALID_INTEREST',
          'Unknown interest',
        );
      if (old)
        await tx.profile.update({
          where: { accountId },
          data: { ...fields, version: { increment: 1 } },
        });
      else
        await tx.profile.create({
          data: { ...fields, accountId, displayName: input.displayName! },
        });
      if (uniqueSkills) {
        await tx.profileSkill.deleteMany({ where: { accountId } });
        await tx.profileSkill.createMany({
          data: uniqueSkills.map((skillId) => ({ accountId, skillId })),
        });
      }
      if (uniqueInterests) {
        await tx.profileInterest.deleteMany({ where: { accountId } });
        await tx.profileInterest.createMany({
          data: uniqueInterests.map((interestId) => ({ accountId, interestId })),
        });
      }
      return tx.profile.findUniqueOrThrow({ where: { accountId }, select: profileSelect });
    });
  }
}
