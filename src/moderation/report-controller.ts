import { z } from 'zod';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId, pageQuery } from '../shared/validation.js';
import type { ReportAccess } from './report-repository.js';

const reportInput = z.strictObject({
  reason: z.string().trim().min(10).max(3000),
  targetAccountId: entityId.optional(),
  targetProjectId: entityId.optional(),
  targetOpportunityId: entityId.optional(),
  targetMessageId: entityId.optional(),
}).refine(({ targetAccountId, targetProjectId, targetOpportunityId, targetMessageId }) =>
  [targetAccountId, targetProjectId, targetOpportunityId, targetMessageId].filter(Boolean).length === 1,
);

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
    pending: withVerifiedMember(sessions, async (request, response) => {
      const query = pageQuery.safeParse(request.query);
      if (!query.success) {
        response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Check the page and limit.' } });
        return;
      }
      if (!reports) throw new Error('Report storage is unavailable.');
      response.status(200).json({ data: await reports.pending(query.data) });
    }, false, true),
  };
}
