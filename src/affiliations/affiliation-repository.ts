import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';

type AffiliationInput = {
  departmentId: string;
  kind: 'STUDENT' | 'ALUMNUS' | 'FACULTY';
  institutionalIdentifier?: string;
  startYear: number;
  endYear?: number;
  evidenceRef?: string;
};

type ReviewDecision = 'APPROVED' | 'REJECTED' | 'REVOKED';
type Page = { page: number; limit: number };

export async function hasPublishingAffiliation(tx: Prisma.TransactionClient, accountId: string): Promise<boolean> {
  const matches = await tx.$queryRaw<{ id: string }[]>`
    SELECT v."id"
    FROM "VerificationRequest" v
    JOIN "Affiliation" a ON a."id" = v."affiliationId"
    WHERE a."accountId" = ${accountId}::uuid
      AND a."kind" IN ('ALUMNUS', 'FACULTY')
      AND v."status" = 'APPROVED'
    LIMIT 1 FOR SHARE OF v
  `;
  return matches.length > 0;
}

export class AffiliationRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  mine(accountId: string) {
    return this.database.affiliation.findMany({
      where: { accountId },
      include: { department: true, verificationRequests: { orderBy: { submittedAt: 'desc' } } },
      orderBy: [{ startYear: 'desc' }, { id: 'asc' }],
    });
  }

  async submit(accountId: string, { evidenceRef, ...fields }: AffiliationInput) {
    const department = await this.database.department.findUnique({ where: { id: fields.departmentId } });
    if (!department) return null;
    return this.database.affiliation.create({
      data: { ...fields, accountId, verificationRequests: { create: { evidenceRef } } },
      include: { department: true, verificationRequests: true },
    });
  }

  pending({ page, limit }: Page) {
    return this.database.verificationRequest.findMany({
      where: { status: 'PENDING' },
      include: {
        affiliation: { include: {
          department: true,
          account: { select: { id: true, email: true, profile: { select: { displayName: true } } } },
        } },
      },
      orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async review(reviewerId: string, id: string, decision: ReviewDecision, reason: string) {
    const now = new Date();
    const [reviewed] = await this.database.verificationRequest.updateManyAndReturn({
      where: {
        id,
        status: decision === 'REVOKED' ? 'APPROVED' : 'PENDING',
        affiliation: { accountId: { not: reviewerId } },
      },
      data: {
        reviewerId, status: decision, reviewReason: reason,
        ...(decision === 'REVOKED' ? { revokedAt: now } : { reviewedAt: now }),
      },
    });
    if (reviewed) return reviewed;
    const current = await this.database.verificationRequest.findUnique({
      where: { id }, select: { affiliation: { select: { accountId: true } } },
    });
    if (!current) return null;
    return current.affiliation.accountId === reviewerId ? 'self_review' : 'invalid_state';
  }
}

export type AffiliationAccess = Pick<AffiliationRepository, 'mine' | 'submit' | 'pending' | 'review'>;
