import type { AppContext } from '../shared/types.js';
import { invariant } from '../shared/errors.js';
import { requireParticipant, eligibleAccountWhere } from './policy.service.js';
import { pageQuery, pagination } from '../shared/validation.js';
import type { z } from 'zod';
export interface OpportunityInput {
  title: string;
  description: string;
  type: string;
  eligibility: string;
  deadline?: string;
  applicationUrl?: string;
  locationMode: string;
  skillIds?: string[];
}
export type OpportunityPatch = Partial<
  Omit<OpportunityInput, 'skillIds' | 'deadline' | 'applicationUrl'>
> & { deadline?: string | null; applicationUrl?: string | null };
const include = {
  skills: { include: { skill: true } },
  author: { select: { id: true, profile: { select: { displayName: true } } } },
} as const;
export class OpportunityService {
  constructor(private readonly ctx: AppContext) {}
  private live() {
    return {
      status: 'OPEN' as const,
      OR: [{ deadline: null }, { deadline: { gt: new Date() } }],
      author: eligibleAccountWhere,
    };
  }
  async search(accountId: string, query: z.infer<typeof pageQuery>) {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.opportunity.findMany({
      where: {
        AND: [
          this.live(),
          ...(query.q
            ? [
                {
                  OR: [
                    { title: { contains: query.q, mode: 'insensitive' as const } },
                    { description: { contains: query.q, mode: 'insensitive' as const } },
                    {
                      skills: {
                        some: {
                          skill: { name: { contains: query.q, mode: 'insensitive' as const } },
                        },
                      },
                    },
                  ],
                },
              ]
            : []),
        ],
      },
      include,
      ...pagination(query),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }
  async get(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    const record = await this.ctx.prisma.opportunity.findFirst({
      where: { id, OR: [{ authorId: accountId }, this.live()] },
      include,
    });
    invariant(record, 404, 'OPPORTUNITY_NOT_FOUND', 'Opportunity not found');
    return record;
  }
  async create(accountId: string, input: OpportunityInput) {
    const member = await requireParticipant(this.ctx.prisma, accountId);
    invariant(
      member.affiliations.some((a) => ['ALUMNUS', 'FACULTY'].includes(a.kind)),
      403,
      'PUBLISHER_REQUIRED',
      'An approved alumni or faculty affiliation is required to publish opportunities',
    );
    const { skillIds, ...fields } = input;
    return this.ctx.prisma.opportunity.create({
      data: {
        ...fields,
        authorId: accountId,
        skills: { create: [...new Set(skillIds ?? [])].map((skillId) => ({ skillId })) },
      },
      include,
    });
  }
  async update(accountId: string, id: string, input: OpportunityPatch) {
    await requireParticipant(this.ctx.prisma, accountId);
    const { title, description, type, eligibility, deadline, applicationUrl, locationMode } = input;
    invariant(
      [title, description, type, eligibility, deadline, applicationUrl, locationMode].some(
        (v) => v !== undefined,
      ),
      400,
      'EMPTY_PATCH',
      'At least one opportunity field is required',
    );
    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Opportunity" WHERE id=${id}::uuid FOR UPDATE`;
      const member = await requireParticipant(tx, accountId);
      invariant(
        member.affiliations.some((a) => ['ALUMNUS', 'FACULTY'].includes(a.kind)),
        403,
        'PUBLISHER_REQUIRED',
        'An approved alumni or faculty affiliation is required to publish opportunities',
      );
      const opportunity = await tx.opportunity.findUnique({
        where: { id },
        select: { authorId: true, status: true },
      });
      invariant(
        opportunity && opportunity.authorId === accountId,
        404,
        'OPPORTUNITY_NOT_FOUND',
        'Owned opportunity not found',
      );
      invariant(
        opportunity.status === 'OPEN',
        409,
        'OPPORTUNITY_CLOSED',
        'Only an open opportunity can be edited',
      );
      return tx.opportunity.update({
        where: { id },
        data: {
          title,
          description,
          type,
          eligibility,
          applicationUrl,
          locationMode,
          ...(deadline !== undefined
            ? { deadline: deadline === null ? null : new Date(deadline) }
            : {}),
        },
        include,
      });
    });
  }
  async close(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    const changed = await this.ctx.prisma.opportunity.updateMany({
      where: { id, authorId: accountId, status: 'OPEN' },
      data: { status: 'CLOSED' },
    });
    invariant(changed.count, 404, 'OPPORTUNITY_NOT_FOUND', 'Open owned opportunity not found');
    return { id, status: 'CLOSED' };
  }
  async save(accountId: string, id: string) {
    await this.get(accountId, id);
    return this.ctx.prisma.savedOpportunity.upsert({
      where: { accountId_opportunityId: { accountId, opportunityId: id } },
      create: { accountId, opportunityId: id },
      update: {},
    });
  }
  async unsave(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    await this.ctx.prisma.savedOpportunity.deleteMany({ where: { accountId, opportunityId: id } });
    return { removed: true };
  }
  async saved(accountId: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.savedOpportunity.findMany({
      where: { accountId, opportunity: this.live() },
      include: { opportunity: { include } },
      orderBy: { savedAt: 'desc' },
      take: 100,
    });
  }
}
