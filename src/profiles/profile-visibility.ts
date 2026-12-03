import type { Prisma } from '../generated/prisma/client.js';

export function visibleProfiles(viewerId: string): Prisma.ProfileWhereInput {
  return {
    account: { emailVerifiedAt: { not: null } },
    OR: [
      { accountId: viewerId },
      { visibility: 'MEMBERS' },
      {
        visibility: 'CONNECTIONS',
        account: {
          OR: [
            { sentConnections: { some: { recipientId: viewerId, status: 'ACCEPTED' } } },
            { receivedConnections: { some: { requesterId: viewerId, status: 'ACCEPTED' } } },
          ],
        },
      },
    ],
  };
}
