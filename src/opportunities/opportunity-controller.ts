import type { Request, Response } from 'express';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId, pageQuery } from '../shared/validation.js';
import { PublisherRequiredError, type OpportunityAccess } from './opportunity-repository.js';
import { opportunityInput, opportunityPatch, opportunityQuery } from './opportunity-validation.js';

function invalid(response: Response, message: string): void {
  response.status(400).json({ error: { code: 'INVALID_OPPORTUNITY', message } });
}

function notFound(response: Response): void {
  response.status(404).json({ error: { code: 'OPPORTUNITY_NOT_FOUND', message: 'Opportunity not found.' } });
}

export function createOpportunityHandlers(sessions?: SessionAccess, opportunities?: OpportunityAccess) {
  const member = (
    handle: (request: Request, response: Response, viewerId: string, access: OpportunityAccess) => Promise<void>,
    write = false,
  ) => withVerifiedMember(sessions, async (request, response, viewerId) => {
    if (!opportunities) throw new Error('Opportunity storage is unavailable.');
    try {
      await handle(request, response, viewerId, opportunities);
    } catch (error) {
      if (!(error instanceof PublisherRequiredError)) throw error;
      response.status(403).json({ error: { code: 'PUBLISHER_REQUIRED', message: error.message } });
    }
  }, write);

  const change = (close: boolean) => member(async (request, response, authorId, access) => {
    const id = entityId.safeParse(request.params.id);
    const patch = close ? undefined : opportunityPatch.safeParse(request.body);
    if (!id.success || (patch && !patch.success)) return invalid(response, 'Check the opportunity ID and fields.');
    const record = await access.change(authorId, id.data, patch ? patch.data : { status: 'CLOSED' });
    if (!record) return notFound(response);
    response.status(200).json({ data: record });
  }, true);

  const bookmark = (save: boolean) => member(async (request, response, accountId, access) => {
    const id = entityId.safeParse(request.params.id);
    if (!id.success) return invalid(response, 'Enter a valid opportunity ID.');
    if (save && !(await access.save(accountId, id.data))) return notFound(response);
    if (!save) await access.unsave(accountId, id.data);
    response.status(200).json({ data: { saved: save } });
  }, true);

  return {
    update: change(false),
    close: change(true),
    save: bookmark(true),
    unsave: bookmark(false),
    list: member(async (request, response, viewerId, access) => {
      const query = opportunityQuery.safeParse(request.query);
      if (!query.success) return invalid(response, 'Check the search term, page and limit.');
      response.status(200).json({ data: await access.list(viewerId, query.data) });
    }),
    saved: member(async (request, response, accountId, access) => {
      const query = pageQuery.safeParse(request.query);
      if (!query.success) return invalid(response, 'Check the page and limit.');
      response.status(200).json({ data: await access.saved(accountId, query.data) });
    }),
    detail: member(async (request, response, viewerId, access) => {
      const id = entityId.safeParse(request.params.id);
      if (!id.success) return invalid(response, 'Enter a valid opportunity ID.');
      const record = await access.detail(viewerId, id.data);
      if (!record) return notFound(response);
      response.status(200).json({ data: record });
    }),
    create: member(async (request, response, authorId, access) => {
      const body = opportunityInput.safeParse(request.body);
      if (!body.success) return invalid(response, body.error.issues[0]?.message ?? 'Check the opportunity fields.');
      const record = await access.create(authorId, body.data);
      if (!record) return invalid(response, 'Choose skills from the catalog.');
      response.status(201).json({ data: record });
    }, true),
  };
}
