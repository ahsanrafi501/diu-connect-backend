import type { Prisma, PrismaClient } from '@prisma/client';
import { invariant } from '../shared/errors.js';
export type Database = PrismaClient | Prisma.TransactionClient;
export const memberSelect = {
  id: true,
  status: true,
  emailVerifiedAt: true,
  profile: { select: { displayName: true } },
  affiliations: {
    where: { verificationRequests: { some: { status: 'APPROVED', revokedAt: null } } },
    select: { id: true, kind: true },
  },
  accessRoles: { select: { role: { select: { code: true } } } },
} as const;
export async function requireActive(db: Database, accountId: string) {
  const account = await db.account.findUnique({ where: { id: accountId }, select: memberSelect });
  invariant(
    account && account.status === 'ACTIVE' && account.emailVerifiedAt,
    403,
    'ACCOUNT_UNAVAILABLE',
    'An active, email-verified account is required',
  );
  return account;
}
export async function requireParticipant(db: Database, accountId: string) {
  const account = await requireActive(db, accountId);
  invariant(
    account.profile?.displayName && account.affiliations.length > 0,
    403,
    'VERIFICATION_REQUIRED',
    'A complete profile and approved affiliation are required',
  );
  return account;
}
export async function requireModerator(db: Database, accountId: string) {
  const account = await requireActive(db, accountId);
  invariant(
    account.accessRoles.some((r) => ['MODERATOR', 'ADMIN'].includes(r.role.code)),
    403,
    'MODERATOR_REQUIRED',
    'Moderator access is required',
  );
  return account;
}
export const eligibleAccountWhere = {
  status: 'ACTIVE',
  emailVerifiedAt: { not: null },
  affiliations: {
    some: { verificationRequests: { some: { status: 'APPROVED', revokedAt: null } } },
  },
} satisfies Prisma.AccountWhereInput;
export function visibleProfileWhere(viewerId: string): Prisma.ProfileWhereInput {
  return {
    account: eligibleAccountWhere,
    OR: [
      { accountId: viewerId },
      { visibility: 'MEMBERS' },
      {
        visibility: 'CONNECTIONS',
        account: {
          OR: [
            { requestedConnections: { some: { recipientId: viewerId, status: 'ACCEPTED' } } },
            { receivedConnections: { some: { requesterId: viewerId, status: 'ACCEPTED' } } },
          ],
        },
      },
    ],
  };
}
