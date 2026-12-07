import type { z } from 'zod';
import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import { canAccessConversation } from '../messages/message-repository.js';
import { openOpportunities } from '../opportunities/opportunity-repository.js';
import { visibleProfiles } from '../profiles/profile-visibility.js';
import { openProjects } from '../projects/project-repository.js';
import type { pageQuery } from '../shared/validation.js';

type ReportInput = {
  reason: string;
  targetAccountId?: string;
  targetProjectId?: string;
  targetOpportunityId?: string;
  targetMessageId?: string;
};

async function canReportTarget(tx: Prisma.TransactionClient, reporterId: string, target: ReportInput) {
  if (target.targetAccountId) {
    return target.targetAccountId !== reporterId && Boolean(await tx.profile.findFirst({
      where: { ...visibleProfiles(reporterId), accountId: target.targetAccountId },
      select: { accountId: true },
    }));
  }
  if (target.targetProjectId) {
    return Boolean(await tx.project.findFirst({
      where: { id: target.targetProjectId, OR: [{ ownerId: reporterId }, openProjects()] },
      select: { id: true },
    }));
  }
  if (target.targetOpportunityId) {
    return Boolean(await tx.opportunity.findFirst({
      where: { id: target.targetOpportunityId, OR: [{ authorId: reporterId }, openOpportunities()] },
      select: { id: true },
    }));
  }
  if (!target.targetMessageId) return false;
  const message = await tx.message.findFirst({
    where: { id: target.targetMessageId, senderId: { not: reporterId } },
    select: { conversationId: true },
  });
  return message ? canAccessConversation(tx, message.conversationId, reporterId) : false;
}

export class ReportRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  submit(reporterId: string, input: ReportInput) {
    return this.database.$transaction(async (tx) => {
      if (!(await canReportTarget(tx, reporterId, input))) return null;
      const [created] = await tx.report.createManyAndReturn({
        data: { ...input, reporterId },
        skipDuplicates: true,
      });
      return created ?? 'duplicate';
    });
  }

  async pending({ page, limit }: z.infer<typeof pageQuery>) {
    const rows = await this.database.report.findMany({
      where: { status: 'OPEN' },
      include: {
        targetAccount: { select: { id: true, profile: { select: { displayName: true } } } },
        targetProject: { select: { id: true, title: true, description: true, ownerId: true, status: true } },
        targetOpportunity: { select: { id: true, title: true, description: true, authorId: true, status: true } },
        targetMessage: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
    return rows.map((report) => ({
      ...report,
      targetAccount: report.targetAccount && { ...report.targetAccount, status: 'ACTIVE' },
      targetMessage: report.targetMessage && { ...report.targetMessage, removedAt: null },
      actions: [],
    }));
  }
}

export type ReportAccess = Pick<ReportRepository, 'submit' | 'pending'>;
