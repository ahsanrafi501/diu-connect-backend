import type { z } from 'zod';
import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { pageQuery } from '../shared/validation.js';

export async function canAccessConversation(tx: Prisma.TransactionClient, conversationId: string, viewerId: string) {
  // Lock the connection until the read or write completes so removal cannot overtake it.
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT v."id"
    FROM "Conversation" v
    JOIN "Connection" c ON c."id" = v."connectionId"
    JOIN "Account" sender ON sender."id" = c."requesterId"
    JOIN "Account" recipient ON recipient."id" = c."recipientId"
    WHERE v."id" = ${conversationId}::uuid
      AND c."status" = 'ACCEPTED'
      AND ${viewerId}::uuid IN (c."requesterId", c."recipientId")
      AND sender."emailVerifiedAt" IS NOT NULL
      AND recipient."emailVerifiedAt" IS NOT NULL
      AND sender."status" = 'ACTIVE'
      AND recipient."status" = 'ACTIVE'
    FOR SHARE OF c
  `;
  return rows.length === 1;
}

export class MessageRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  list(conversationId: string, viewerId: string, { page, limit }: z.infer<typeof pageQuery>) {
    return this.database.$transaction(async (tx) => {
      if (!(await canAccessConversation(tx, conversationId, viewerId))) return null;
      return tx.message.findMany({
        where: { conversationId, removedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      });
    });
  }

  send(conversationId: string, senderId: string, body: string) {
    return this.database.$transaction(async (tx) => {
      if (!(await canAccessConversation(tx, conversationId, senderId))) return null;
      return tx.message.create({ data: { conversationId, senderId, body } });
    });
  }
}

export type MessageAccess = Pick<MessageRepository, 'list' | 'send'>;
