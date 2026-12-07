import type { AppContext } from '../shared/types.js';
import type { ModerationActionType } from '@prisma/client';
import { invariant } from '../shared/errors.js';
import { requireParticipant, requireModerator } from './policy.service.js';
import { ProfileService } from './profile.service.js';
import { ProjectService } from './project.service.js';
import { OpportunityService } from './opportunity.service.js';
export interface ReportInput {
  targetAccountId?: string;
  targetProjectId?: string;
  targetOpportunityId?: string;
  targetMessageId?: string;
  reason: string;
}
export class ModerationService {
  constructor(private readonly ctx: AppContext) {}
  async report(accountId: string, input: ReportInput) {
    await requireParticipant(this.ctx.prisma, accountId);
    invariant(
      Object.entries(input).filter(([k, v]) => k.startsWith('target') && v).length === 1,
      400,
      'ONE_TARGET_REQUIRED',
      'Exactly one target is required',
    );
    if (input.targetAccountId)
      await new ProfileService(this.ctx).get(accountId, input.targetAccountId);
    if (input.targetProjectId)
      await new ProjectService(this.ctx).get(accountId, input.targetProjectId);
    if (input.targetOpportunityId)
      await new OpportunityService(this.ctx).get(accountId, input.targetOpportunityId);
    if (input.targetMessageId) {
      const message = await this.ctx.prisma.message.findUnique({
        where: { id: input.targetMessageId },
        include: { conversation: { include: { connection: true } } },
      });
      invariant(
        message &&
          [
            message.conversation.connection.requesterId,
            message.conversation.connection.recipientId,
          ].includes(accountId),
        404,
        'MESSAGE_NOT_FOUND',
        'Message not found',
      );
    }
    return this.ctx.prisma.report.create({ data: { ...input, reporterId: accountId } });
  }
  async list(accountId: string, skip: number, take: number) {
    await requireModerator(this.ctx.prisma, accountId);
    return this.ctx.prisma.report.findMany({
      where: { status: 'OPEN' },
      include: {
        actions: true,
        targetAccount: {
          select: { id: true, status: true, profile: { select: { displayName: true } } },
        },
        targetProject: {
          select: { id: true, title: true, description: true, ownerId: true, status: true },
        },
        targetOpportunity: {
          select: { id: true, title: true, description: true, authorId: true, status: true },
        },
        targetMessage: {
          select: {
            id: true,
            conversationId: true,
            senderId: true,
            body: true,
            removedAt: true,
            createdAt: true,
          },
        },
      },
      skip,
      take,
      orderBy: { createdAt: 'asc' },
    });
  }
  async decide(accountId: string, id: string, type: ModerationActionType, notes: string) {
    await requireModerator(this.ctx.prisma, accountId);
    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Report" WHERE id=${id}::uuid FOR UPDATE`;
      const report = await tx.report.findUnique({ where: { id } });
      invariant(report, 404, 'REPORT_NOT_FOUND', 'Report not found');
      invariant(report.status === 'OPEN', 409, 'REPORT_CLOSED', 'Report was already reviewed');
      invariant(
        report.reporterId !== accountId && report.targetAccountId !== accountId,
        403,
        'CONFLICTED_REVIEW',
        'You cannot review your own report or a report targeting yourself',
      );
      if (type === 'SUSPEND_ACCOUNT') {
        invariant(
          report.targetAccountId,
          400,
          'INVALID_ACTION',
          'This action requires an account target',
        );
        await tx.account.update({
          where: { id: report.targetAccountId },
          data: { status: 'SUSPENDED' },
        });
      }
      if (type === 'REMOVE_CONTENT') {
        invariant(
          report.targetProjectId || report.targetOpportunityId || report.targetMessageId,
          400,
          'INVALID_ACTION',
          'This action requires a content target',
        );
        if (report.targetProjectId)
          await tx.project.update({
            where: { id: report.targetProjectId },
            data: { status: 'ARCHIVED' },
          });
        if (report.targetOpportunityId)
          await tx.opportunity.update({
            where: { id: report.targetOpportunityId },
            data: { status: 'REMOVED' },
          });
        if (report.targetMessageId)
          await tx.message.update({
            where: { id: report.targetMessageId },
            data: { removedAt: new Date() },
          });
      }
      const action = await tx.moderationAction.create({
        data: { reportId: id, moderatorId: accountId, type, notes },
      });
      await tx.report.update({
        where: { id },
        data: { status: type === 'NO_ACTION' ? 'DISMISSED' : 'RESOLVED' },
      });
      return action;
    });
  }
}
