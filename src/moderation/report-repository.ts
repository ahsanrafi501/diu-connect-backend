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
type Decision = 'NO_ACTION' | 'REMOVE_CONTENT' | 'SUSPEND_ACCOUNT';
type ReportStatus = 'OPEN' | 'DISMISSED' | 'RESOLVED';

export class ReportDecisionError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

async function canReportTarget(tx: Prisma.TransactionClient, reporterId: string, target: ReportInput) {
  if (target.targetAccountId) {
    return target.targetAccountId !== reporterId && Boolean(await tx.profile.findFirst({
      where: { ...visibleProfiles(reporterId), accountId: target.targetAccountId },
      select: { accountId: true },
    }));
  }
  if (target.targetProjectId) {
    return Boolean(await tx.project.findFirst({
      where: { id: target.targetProjectId, status: { not: 'REMOVED' }, OR: [{ ownerId: reporterId }, openProjects()] },
      select: { id: true },
    }));
  }
  if (target.targetOpportunityId) {
    return Boolean(await tx.opportunity.findFirst({
      where: { id: target.targetOpportunityId, status: { not: 'REMOVED' }, OR: [{ authorId: reporterId }, openOpportunities()] },
      select: { id: true },
    }));
  }
  if (!target.targetMessageId) return false;
  const message = await tx.message.findFirst({
    where: { id: target.targetMessageId, removedAt: null, senderId: { not: reporterId } },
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

  list({ page, limit, status }: z.infer<typeof pageQuery> & { status: ReportStatus }) {
    return this.database.report.findMany({
      where: { status },
      include: {
        targetAccount: { select: { id: true, status: true, profile: { select: { displayName: true } } } },
        targetProject: { select: { id: true, title: true, description: true, ownerId: true, status: true } },
        targetOpportunity: { select: { id: true, title: true, description: true, authorId: true, status: true } },
        targetMessage: true,
        actions: { select: { id: true, type: true, notes: true, moderatorId: true, createdAt: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  decide(moderatorId: string, id: string, type: Decision, notes: string) {
    return this.database.$transaction(async (tx) => {
      const report = await tx.report.findUnique({
        where: { id },
        include: {
          targetProject: { select: { ownerId: true } },
          targetOpportunity: { select: { authorId: true } },
          targetMessage: { select: { senderId: true } },
        },
      });
      if (!report) throw new ReportDecisionError(404, 'REPORT_NOT_FOUND', 'Report not found.');
      if ([
        report.reporterId, report.targetAccountId, report.targetProject?.ownerId,
        report.targetOpportunity?.authorId, report.targetMessage?.senderId,
      ].includes(moderatorId)) {
        throw new ReportDecisionError(403, 'SELF_REVIEW_DENIED', 'Another moderator must review this report.');
      }
      if ((type === 'SUSPEND_ACCOUNT' && !report.targetAccountId)
        || (type === 'REMOVE_CONTENT' && report.targetAccountId)) {
        throw new ReportDecisionError(400, 'INVALID_MODERATION_ACTION', 'This action does not match the reported target.');
      }

      const status = type === 'NO_ACTION' ? 'DISMISSED' : 'RESOLVED';
      // Claim the open report before acting so a second decision cannot overwrite it.
      const claimed = await tx.report.updateMany({ where: { id, status: 'OPEN' }, data: { status } });
      if (claimed.count !== 1) {
        throw new ReportDecisionError(409, 'REPORT_ALREADY_DECIDED', 'This report has already been decided.');
      }
      if (type === 'SUSPEND_ACCOUNT' && report.targetAccountId) {
        await tx.account.update({ where: { id: report.targetAccountId }, data: { status: 'SUSPENDED' } });
      } else if (type === 'REMOVE_CONTENT') {
        if (report.targetProjectId) {
          await tx.project.update({ where: { id: report.targetProjectId }, data: { status: 'REMOVED' } });
        } else if (report.targetOpportunityId) {
          await tx.opportunity.update({ where: { id: report.targetOpportunityId }, data: { status: 'REMOVED' } });
        } else if (report.targetMessageId) {
          await tx.message.updateMany({
            where: { id: report.targetMessageId, removedAt: null },
            data: { removedAt: new Date() },
          });
        }
      }

      const action = await tx.moderationAction.create({ data: { reportId: id, moderatorId, type, notes } });
      return { id, status, action };
    });
  }
}

export type ReportAccess = Pick<ReportRepository, 'submit' | 'list' | 'decide'>;
