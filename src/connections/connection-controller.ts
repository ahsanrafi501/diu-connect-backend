import type { Response } from 'express';
import { z } from 'zod';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId, pageQuery } from '../shared/validation.js';
import type { ConnectionAccess } from './connection-repository.js';

const invitation = z.strictObject({ recipientId: entityId });
const reply = z.strictObject({ decision: z.enum(['ACCEPTED', 'REJECTED']) });

function invalid(response: Response, message: string): void {
  response.status(400).json({ error: { code: 'INVALID_CONNECTION', message } });
}

function notFound(response: Response): void {
  response.status(404).json({ error: { code: 'CONNECTION_NOT_FOUND', message: 'Connection not found.' } });
}

export function createConnectionHandlers(sessions?: SessionAccess, connections?: ConnectionAccess) {
  return {
    list: withVerifiedMember(sessions, async (request, response, viewerId) => {
      const page = pageQuery.safeParse(request.query);
      if (!page.success) return invalid(response, 'Check the page and limit.');
      if (!connections) throw new Error('Connection storage is unavailable.');
      response.status(200).json({ data: await connections.list(viewerId, page.data) });
    }),
    request: withVerifiedMember(sessions, async (request, response, viewerId) => {
      const body = invitation.safeParse(request.body);
      if (!body.success) return invalid(response, 'Enter a valid recipient account ID.');
      if (body.data.recipientId === viewerId) return invalid(response, 'You cannot connect with yourself.');
      if (!connections) throw new Error('Connection storage is unavailable.');
      const result = await connections.request(viewerId, body.data.recipientId);
      if (!result) {
        response.status(404).json({ error: { code: 'PROFILE_NOT_FOUND', message: 'Profile not found.' } });
        return;
      }
      if (result === 'exists') {
        response.status(409).json({ error: { code: 'CONNECTION_EXISTS', message: 'A connection or request already exists.' } });
        return;
      }
      response.status(201).json({ data: result });
    }, true),
    respond: withVerifiedMember(sessions, async (request, response, viewerId) => {
      const id = entityId.safeParse(request.params.id);
      const body = reply.safeParse(request.body);
      if (!id.success || !body.success) return invalid(response, 'Enter a valid connection ID and decision.');
      if (!connections) throw new Error('Connection storage is unavailable.');
      const result = await connections.respond(id.data, viewerId, body.data.decision);
      if (!result) return notFound(response);
      if (result === 'not_pending') {
        response.status(409).json({ error: { code: 'CONNECTION_NOT_PENDING', message: 'The request is no longer pending.' } });
        return;
      }
      response.status(200).json({ data: result });
    }, true),
    remove: withVerifiedMember(sessions, async (request, response, viewerId) => {
      const id = entityId.safeParse(request.params.id);
      if (!id.success) return invalid(response, 'Enter a valid connection ID.');
      if (!connections) throw new Error('Connection storage is unavailable.');
      if (!(await connections.remove(id.data, viewerId))) return notFound(response);
      response.status(200).json({ data: { removed: true } });
    }, true),
  };
}
