import type { Response } from 'express';
import { z } from 'zod';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId, pageQuery } from '../shared/validation.js';
import type { MessageAccess } from './message-repository.js';

const messageInput = z.strictObject({ body: z.string().trim().min(1).max(5000) });

function notFound(response: Response): void {
  response.status(404).json({ error: { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found.' } });
}

export function createMessageHandlers(sessions?: SessionAccess, messages?: MessageAccess) {
  return {
    list: withVerifiedMember(sessions, async (request, response, viewerId) => {
      const id = entityId.safeParse(request.params.id);
      const query = pageQuery.safeParse(request.query);
      if (!id.success || !query.success) {
        response.status(400).json({ error: { code: 'INVALID_MESSAGE_QUERY', message: 'Check the conversation ID, page and limit.' } });
        return;
      }
      if (!messages) throw new Error('Message storage is unavailable.');
      const result = await messages.list(id.data, viewerId, query.data);
      if (result === null) return notFound(response);
      response.status(200).json({ data: result });
    }),
    send: withVerifiedMember(sessions, async (request, response, senderId) => {
      const id = entityId.safeParse(request.params.id);
      const body = messageInput.safeParse(request.body);
      if (!id.success || !body.success) {
        response.status(400).json({ error: { code: 'INVALID_MESSAGE', message: 'Enter a message of 1–5000 characters for a valid conversation.' } });
        return;
      }
      if (!messages) throw new Error('Message storage is unavailable.');
      const result = await messages.send(id.data, senderId, body.data.body);
      if (!result) return notFound(response);
      response.status(201).json({ data: result });
    }, true),
  };
}
