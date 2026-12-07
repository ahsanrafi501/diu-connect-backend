import { z } from 'zod';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId, pageQuery } from '../shared/validation.js';
import type { AffiliationAccess } from './affiliation-repository.js';

const submission = z.strictObject({
  departmentId: entityId,
  kind: z.enum(['STUDENT', 'ALUMNUS', 'FACULTY']),
  institutionalIdentifier: z.string().trim().min(2).max(100).optional(),
  startYear: z.number().int().min(1970).max(new Date().getFullYear() + 1),
  endYear: z.number().int().min(1970).max(new Date().getFullYear() + 10).optional(),
  evidenceRef: z.string().trim().min(1).max(2048).optional(),
}).refine(({ endYear, startYear }) => endYear === undefined || endYear >= startYear);

const review = z.strictObject({
  decision: z.enum(['APPROVED', 'REJECTED', 'REVOKED']),
  reason: z.string().trim().min(10).max(2000),
});

export function createAffiliationHandlers(sessions?: SessionAccess, affiliations?: AffiliationAccess) {
  return {
    mine: withVerifiedMember(sessions, async (_request, response, accountId) => {
      if (!affiliations) throw new Error('Affiliation storage is unavailable.');
      response.status(200).json({ data: await affiliations.mine(accountId) });
    }),
    submit: withVerifiedMember(sessions, async (request, response, accountId) => {
      const input = submission.safeParse(request.body);
      if (!input.success) {
        response.status(400).json({ error: { code: 'INVALID_AFFILIATION', message: 'Check the affiliation fields and years.' } });
        return;
      }
      if (!affiliations) throw new Error('Affiliation storage is unavailable.');
      const record = await affiliations.submit(accountId, input.data);
      if (!record) {
        response.status(400).json({ error: { code: 'INVALID_DEPARTMENT', message: 'Choose a department from the catalog.' } });
        return;
      }
      response.status(201).json({ data: record });
    }, true),
    pending: withVerifiedMember(sessions, async (request, response) => {
      const query = pageQuery.safeParse(request.query);
      if (!query.success) {
        response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Check the page and limit.' } });
        return;
      }
      if (!affiliations) throw new Error('Affiliation storage is unavailable.');
      response.status(200).json({ data: await affiliations.pending(query.data) });
    }, false, true),
    review: withVerifiedMember(sessions, async (request, response, reviewerId) => {
      const id = entityId.safeParse(request.params.id);
      const input = review.safeParse(request.body);
      if (!id.success || !input.success) {
        response.status(400).json({ error: { code: 'INVALID_REVIEW', message: 'Check the verification ID, decision and reason.' } });
        return;
      }
      if (!affiliations) throw new Error('Affiliation storage is unavailable.');
      const result = await affiliations.review(reviewerId, id.data, input.data.decision, input.data.reason);
      if (!result) {
        response.status(404).json({ error: { code: 'VERIFICATION_NOT_FOUND', message: 'Verification request not found.' } });
      } else if (result === 'self_review') {
        response.status(403).json({ error: { code: 'SELF_REVIEW_DENIED', message: 'Another moderator must review this request.' } });
      } else if (result === 'invalid_state') {
        response.status(409).json({ error: { code: 'INVALID_REVIEW_STATE', message: 'This request can no longer receive that decision.' } });
      } else {
        response.status(200).json({ data: result });
      }
    }, true, true),
  };
}
