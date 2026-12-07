import { hasPublishingAffiliation } from '../affiliations/affiliation-repository.js';
import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import { visibleProfiles } from '../profiles/profile-visibility.js';
import type { OpportunityInput, OpportunityPatch, OpportunityQuery } from './opportunity-validation.js';

const includeSkills = {
  skills: { select: { skill: true }, orderBy: { skill: { name: 'asc' } } },
} satisfies Prisma.OpportunityInclude;

type OpportunityWithSkills = Prisma.OpportunityGetPayload<{ include: typeof includeSkills }>;
export class PublisherRequiredError extends Error {}

async function requirePublisher(tx: Prisma.TransactionClient, authorId: string) {
  if (!(await hasPublishingAffiliation(tx, authorId))) {
    throw new PublisherRequiredError('An approved alumni or faculty affiliation is required.');
  }
}

export function openOpportunities(): Prisma.OpportunityWhereInput {
  return {
    status: 'OPEN',
    author: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
    OR: [{ deadline: null }, { deadline: { gt: new Date() } }],
  };
}

function withAuthor(opportunity: OpportunityWithSkills, names: Map<string, string>) {
  const displayName = names.get(opportunity.authorId);
  return {
    ...opportunity,
    author: { id: opportunity.authorId, profile: displayName === undefined ? null : { displayName } },
  };
}

export class OpportunityRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  async list(viewerId: string, { page, limit, q }: OpportunityQuery) {
    const contains = q.replace(/[\\%_]/g, (character) => '\\' + character);
    const match = { contains, mode: 'insensitive' as const };
    const rows = await this.database.opportunity.findMany({
      where: {
        ...openOpportunities(),
        ...(q ? { AND: { OR: [
          { title: match }, { description: match }, { skills: { some: { skill: { name: match } } } },
        ] } } : {}),
      },
      include: includeSkills,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
    const names = await this.authorNames(viewerId, rows.map(({ authorId }) => authorId));
    return rows.map((row) => withAuthor(row, names));
  }

  async detail(viewerId: string, id: string) {
    const row = await this.database.opportunity.findFirst({
      where: { id, status: { not: 'REMOVED' }, OR: [{ authorId: viewerId }, openOpportunities()] },
      include: includeSkills,
    });
    return row ? withAuthor(row, await this.authorNames(viewerId, [row.authorId])) : null;
  }

  async create(authorId: string, { skillIds = [], ...fields }: OpportunityInput) {
    const names = await this.authorNames(authorId, [authorId]);
    const row = await this.database.$transaction(async (tx) => {
      await requirePublisher(tx, authorId);
      if (skillIds.length > 0 && await tx.skill.count({ where: { id: { in: skillIds } } }) !== skillIds.length) {
        return null;
      }
      return tx.opportunity.create({
        data: { ...fields, authorId, skills: { create: skillIds.map((skillId) => ({ skillId })) } },
        include: includeSkills,
      });
    });
    return row ? withAuthor(row, names) : null;
  }

  async change(authorId: string, id: string, fields: OpportunityPatch | { status: 'CLOSED' }) {
    const names = await this.authorNames(authorId, [authorId]);
    const row = await this.database.$transaction(async (tx) => {
      const where = { id, authorId, status: 'OPEN' as const };
      if (!('status' in fields)) {
        if (!(await tx.opportunity.findFirst({ where, select: { id: true } }))) return null;
        await requirePublisher(tx, authorId);
      }
      const result = await tx.opportunity.updateMany({ where, data: fields });
      return result.count === 1 ? tx.opportunity.findUniqueOrThrow({ where: { id }, include: includeSkills }) : null;
    });
    return row ? withAuthor(row, names) : null;
  }

  async saved(accountId: string, { page, limit }: Pick<OpportunityQuery, 'page' | 'limit'>) {
    const rows = await this.database.savedOpportunity.findMany({
      where: { accountId, opportunity: openOpportunities() },
      include: { opportunity: { include: includeSkills } },
      orderBy: [{ savedAt: 'desc' }, { opportunityId: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
    const names = await this.authorNames(accountId, rows.map(({ opportunity }) => opportunity.authorId));
    return rows.map(({ savedAt, opportunity }) => ({ savedAt, opportunity: withAuthor(opportunity, names) }));
  }

  save(accountId: string, opportunityId: string) {
    return this.database.$transaction(async (tx) => {
      const row = await tx.opportunity.findFirst({
        where: { id: opportunityId, ...openOpportunities() },
        select: { id: true },
      });
      if (!row) return false;
      await tx.savedOpportunity.createMany({ data: { accountId, opportunityId }, skipDuplicates: true });
      return true;
    });
  }

  async unsave(accountId: string, opportunityId: string): Promise<void> {
    await this.database.savedOpportunity.deleteMany({ where: { accountId, opportunityId } });
  }

  private async authorNames(viewerId: string, authorIds: string[]) {
    if (authorIds.length === 0) return new Map<string, string>();
    const rows = await this.database.profile.findMany({
      where: { ...visibleProfiles(viewerId), accountId: { in: [...new Set(authorIds)] } },
      select: { accountId: true, displayName: true },
    });
    return new Map(rows.map(({ accountId, displayName }) => [accountId, displayName]));
  }
}

export type OpportunityAccess = Pick<OpportunityRepository, 'list' | 'detail' | 'create' | 'change' | 'saved' | 'save' | 'unsave'>;
