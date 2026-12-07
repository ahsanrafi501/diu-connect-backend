import type { Request, Response } from 'express';
import { z } from 'zod';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId, pageQuery } from '../shared/validation.js';
import { ApplicationError, type ApplicationAccess } from './application-repository.js';

const applicationInput = z.strictObject({ introduction: z.string().trim().min(20).max(3000) });
const decisionInput = z.strictObject({ decision: z.enum(['ACCEPTED', 'DECLINED']) });

function invalid(response: Response, message: string): void {
  response.status(400).json({ error: { code: 'INVALID_APPLICATION', message } });
}

export function createApplicationHandlers(sessions?: SessionAccess, applications?: ApplicationAccess) {
  const member = (
    handle: (request: Request, response: Response, accountId: string, access: ApplicationAccess) => Promise<void>,
    write = false,
  ) => withVerifiedMember(sessions, async (request, response, accountId) => {
    if (!applications) throw new Error('Application storage is unavailable.');
    try {
      await handle(request, response, accountId, applications);
    } catch (error) {
      if (!(error instanceof ApplicationError)) throw error;
      response.status(error.status).json({ error: { code: error.code, message: error.message } });
    }
  }, write);

  return {
    list: member(async (request, response, accountId, access) => {
      const query = pageQuery.safeParse(request.query);
      if (!query.success) return invalid(response, 'Check the page and limit.');
      response.status(200).json({ data: await access.list(accountId, query.data) });
    }),
    apply: member(async (request, response, accountId, access) => {
      const id = entityId.safeParse(request.params.id);
      const body = applicationInput.safeParse(request.body);
      if (!id.success || !body.success) return invalid(response, 'Enter a valid role and an introduction of 20–3000 characters.');
      response.status(201).json({ data: await access.apply(accountId, id.data, body.data.introduction) });
    }, true),
    withdraw: member(async (request, response, accountId, access) => {
      const id = entityId.safeParse(request.params.id);
      if (!id.success) return invalid(response, 'Enter a valid application ID.');
      response.status(200).json({ data: await access.withdraw(accountId, id.data) });
    }, true),
    decide: member(async (request, response, accountId, access) => {
      const id = entityId.safeParse(request.params.id);
      const body = decisionInput.safeParse(request.body);
      if (!id.success || !body.success) return invalid(response, 'Enter a valid application ID and decision.');
      response.status(200).json({ data: await access.decide(accountId, id.data, body.data.decision) });
    }, true),
  };
}
