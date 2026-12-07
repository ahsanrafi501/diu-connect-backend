import type { AppContext } from '../shared/types.js';
import { invariant } from '../shared/errors.js';
import { requireParticipant, visibleProfileWhere } from './policy.service.js';
export const connectionPair = (a: string, b: string) =>
  [a.toLowerCase(), b.toLowerCase()].sort().join(':');
export class ConnectionService {
  constructor(private readonly ctx: AppContext) {}
  async mine(accountId: string, skip: number, take: number) {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.connection.findMany({
      where: { OR: [{ requesterId: accountId }, { recipientId: accountId }] },
      select: {
        id: true,
        requesterId: true,
        recipientId: true,
        status: true,
        createdAt: true,
        respondedAt: true,
        conversation: { select: { id: true } },
        requester: { select: { id: true, profile: { select: { displayName: true } } } },
        recipient: { select: { id: true, profile: { select: { displayName: true } } } },
      },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
    });
  }
  async request(accountId: string, recipientId: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    invariant(
      accountId !== recipientId,
      400,
      'SELF_CONNECTION',
      'You cannot connect with yourself',
    );
    await requireParticipant(this.ctx.prisma, recipientId);
    invariant(
      await this.ctx.prisma.profile.findFirst({
        where: { AND: [{ accountId: recipientId }, visibleProfileWhere(accountId)] },
        select: { accountId: true },
      }),
      404,
      'PROFILE_NOT_FOUND',
      'Member not found',
    );
    const pairKey = connectionPair(accountId, recipientId);
    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${pairKey}))`;
      const old = await tx.connection.findUnique({ where: { pairKey } });
      invariant(
        !old || !['PENDING', 'ACCEPTED'].includes(old.status),
        409,
        'CONNECTION_EXISTS',
        'Connection or pending request already exists',
      );
      if (old)
        return tx.connection.update({
          where: { id: old.id },
          data: { requesterId: accountId, recipientId, status: 'PENDING', respondedAt: null },
        });
      return tx.connection.create({ data: { requesterId: accountId, recipientId, pairKey } });
    });
  }
  async respond(accountId: string, id: string, decision: 'ACCEPTED' | 'REJECTED') {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Connection" WHERE id = ${id}::uuid FOR UPDATE`;
      const connection = await tx.connection.findUnique({ where: { id } });
      invariant(
        connection && connection.recipientId === accountId,
        404,
        'CONNECTION_NOT_FOUND',
        'Connection request not found',
      );
      invariant(connection.status === 'PENDING', 409, 'INVALID_STATE', 'Connection is not pending');
      await requireParticipant(tx, connection.requesterId);
      return tx.connection.update({
        where: { id },
        data: {
          status: decision,
          respondedAt: new Date(),
          ...(decision === 'ACCEPTED'
            ? { conversation: { upsert: { create: {}, update: {} } } }
            : {}),
        },
        include: { conversation: true },
      });
    });
  }
  async remove(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    const changed = await this.ctx.prisma.connection.updateMany({
      where: {
        id,
        OR: [{ requesterId: accountId }, { recipientId: accountId }],
        status: { in: ['ACCEPTED', 'PENDING'] },
      },
      data: { status: 'REMOVED', respondedAt: new Date() },
    });
    invariant(changed.count, 404, 'CONNECTION_NOT_FOUND', 'Connection not found');
    return { removed: true };
  }
  private async allowed(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    const conversation = await this.ctx.prisma.conversation.findUnique({
      where: { id },
      include: { connection: true },
    });
    invariant(
      conversation &&
        conversation.connection.status === 'ACCEPTED' &&
        [conversation.connection.requesterId, conversation.connection.recipientId].includes(
          accountId,
        ),
      404,
      'CONVERSATION_NOT_FOUND',
      'Conversation not found',
    );
    await requireParticipant(this.ctx.prisma, conversation.connection.requesterId);
    await requireParticipant(this.ctx.prisma, conversation.connection.recipientId);
    return conversation;
  }
  async messages(accountId: string, id: string, skip: number, take: number) {
    await this.allowed(accountId, id);
    return this.ctx.prisma.message.findMany({
      where: { conversationId: id, removedAt: null },
      select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true },
      skip,
      take,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }
  async send(accountId: string, id: string, body: string) {
    await this.allowed(accountId, id);
    return this.ctx.prisma.$transaction(async (tx) => {
      const conversation = await tx.conversation.findUnique({ where: { id } });
      invariant(conversation, 404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
      await tx.$queryRaw`SELECT id FROM "Connection" WHERE id = ${conversation.connectionId}::uuid FOR UPDATE`;
      const connection = await tx.connection.findUnique({
        where: { id: conversation.connectionId },
      });
      invariant(
        connection?.status === 'ACCEPTED',
        409,
        'CONNECTION_REMOVED',
        'Connection is no longer accepted',
      );
      return tx.message.create({ data: { conversationId: id, senderId: accountId, body } });
    });
  }
}
