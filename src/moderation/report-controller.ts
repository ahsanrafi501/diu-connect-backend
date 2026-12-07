import { z } from 'zod';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId, pageQuery } from '../shared/validation.js';
import { ReportDecisionError, type ReportAccess } from './report-repository.js';

const reportInput = z.strictObject({
  reason: z.string().trim().min(10).max(3000),
  targetAccountId: entityId.optional(),
  targetProjectId: entityId.optional(),
  targetOpportunityId: entityId.optional(),
  targetMessageId: entityId.optional(),
}).refine(({ targetAccountId, targetProjectId, targetOpportunityId, targetMessageId }) =>
  [targetAccountId, targetProjectId, targetOpportunityId, targetMessageId].filter(Boolean).length === 1,
);
const moderationQuery = pageQuery.extend({ status: z.enum(['OPEN', 'DISMISSED', 'RESOLVED']).default('OPEN') });
const decisionInput = z.strictObject({
  type: z.enum(['NO_ACTION', 'REMOVE_CONTENT', 'SUSPEND_ACCOUNT']),
  notes: z.string().trim().min(10).max(3000),
});

export function createReportHandlers(sessions?: SessionAccess, reports?: ReportAccess) {
  return {
    submit: withVerifiedMember(sessions, async (request, response, reporterId) => {
      const input = reportInput.safeParse(request.body);
      if (!input.success) {
        response.status(400).json({ error: { code: 'INVALID_REPORT', message: 'Choose one target and provide a reason.' } });
        return;
      }
      if (!reports) throw new Error('Report storage is unavailable.');
      const result = await reports.submit(reporterId, input.data);
      if (!result) {
        response.status(404).json({ error: { code: 'REPORT_TARGET_NOT_FOUND', message: 'Report target not found.' } });
      } else if (result === 'duplicate') {
        response.status(409).json({ error: { code: 'REPORT_ALREADY_OPEN', message: 'You already have an open report for this target.' } });
      } else {
        response.status(201).json({ data: result });
      }
    }, true),
    list: withVerifiedMember(sessions, async (request, response) => {
      const query = moderationQuery.safeParse(request.query);
      if (!query.success) {
        response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Check the page and limit.' } });
        return;
      }
      if (!reports) throw new Error('Report storage is unavailable.');
      response.status(200).json({ data: await reports.list(query.data) });
    }, false, true),
    decide: withVerifiedMember(sessions, async (request, response, moderatorId) => {
      const id = entityId.safeParse(request.params.id);
      const input = decisionInput.safeParse(request.body);
      if (!id.success || !input.success) {
        response.status(400).json({ error: { code: 'INVALID_MODERATION_ACTION', message: 'Check the report ID, action and notes.' } });
        return;
      }
      if (!reports) throw new Error('Report storage is unavailable.');
      try {
        const result = await reports.decide(moderatorId, id.data, input.data.type, input.data.notes);
        response.status(200).json({ data: result });
      } catch (error) {
        if (!(error instanceof ReportDecisionError)) throw error;
        response.status(error.status).json({ error: { code: error.code, message: error.message } });
      }
    }, true, true),
  };
}
