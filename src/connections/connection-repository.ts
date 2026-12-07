import type { z } from 'zod';
import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import { visibleProfiles } from '../profiles/profile-visibility.js';
import type { pageQuery } from '../shared/validation.js';

const connectionFields = {
  id: true, requesterId: true, recipientId: true, status: true, createdAt: true, respondedAt: true,
} satisfies Prisma.ConnectionSelect;

const memberFields = {
  id: true, status: true, emailVerifiedAt: true, profile: { select: { displayName: true, visibility: true } },
} satisfies Prisma.AccountSelect;

export class ConnectionRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  async list(viewerId: string, { page, limit }: z.infer<typeof pageQuery>) {
    const rows = await this.database.connection.findMany({
      where: { OR: [{ requesterId: viewerId }, { recipientId: viewerId }] },
      select: {
        ...connectionFields,
        conversation: { select: { id: true } },
        requester: { select: memberFields },
        recipient: { select: memberFields },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
    return rows.map(({ requester, recipient, conversation, ...connection }) => {
      const member = ({ id, status, emailVerifiedAt, profile }: typeof requester) => {
        const allowed = status === 'ACTIVE' && emailVerifiedAt && profile && (
          id === viewerId || profile.visibility === 'MEMBERS'
          || (profile.visibility === 'CONNECTIONS' && connection.status === 'ACCEPTED')
        );
        return { id, profile: allowed ? { displayName: profile.displayName } : null };
      };
      return {
        ...connection, requester: member(requester), recipient: member(recipient),
        conversation: connection.status === 'ACCEPTED' && requester.status === 'ACTIVE' && recipient.status === 'ACTIVE'
          ? conversation : null,
      };
    });
  }

  async request(requesterId: string, recipientId: string) {
    const pairKey = [requesterId, recipientId].sort().join(':');
    return this.database.$transaction(async (tx) => {
      const recipient = await tx.profile.findFirst({
        where: { ...visibleProfiles(requesterId), accountId: recipientId },
        select: { accountId: true },
      });
      if (!recipient) return null;

      const [created] = await tx.connection.createManyAndReturn({
        data: { requesterId, recipientId, pairKey },
        skipDuplicates: true,
        select: connectionFields,
      });
      if (created) return created;

      const [reopened] = await tx.connection.updateManyAndReturn({
        where: { pairKey, status: { in: ['REJECTED', 'REMOVED'] } },
        data: { requesterId, recipientId, status: 'PENDING', createdAt: new Date(), respondedAt: null },
        select: connectionFields,
      });
      return reopened ?? 'exists';
    });
  }

  async respond(id: string, recipientId: string, decision: 'ACCEPTED' | 'REJECTED') {
    const where = { id, recipientId, requester: { status: 'ACTIVE' as const, emailVerifiedAt: { not: null } } };
    return this.database.$transaction(async (tx) => {
      const [updated] = await tx.connection.updateManyAndReturn({
        where: { ...where, status: 'PENDING' },
        data: { status: decision, respondedAt: new Date() },
        select: connectionFields,
      });
      if (!updated) {
        const existing = await tx.connection.findFirst({ where, select: { id: true } });
        return existing ? 'not_pending' : null;
      }
      const conversation = decision === 'ACCEPTED' ? await tx.conversation.upsert({
        where: { connectionId: updated.id },
        create: { connectionId: updated.id },
        update: {},
        select: { id: true },
      }) : null;
      return { ...updated, conversation };
    });
  }

  async remove(id: string, memberId: string): Promise<boolean> {
    const removed = await this.database.connection.updateMany({
      where: {
        id, status: { in: ['ACCEPTED', 'PENDING'] },
        OR: [{ requesterId: memberId }, { recipientId: memberId }],
      },
      data: { status: 'REMOVED', respondedAt: new Date() },
    });
    return removed.count === 1;
  }
}

export type ConnectionAccess = Pick<ConnectionRepository, 'list' | 'request' | 'respond' | 'remove'>;
