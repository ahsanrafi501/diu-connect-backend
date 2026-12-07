import type { AffiliationKind, VerificationStatus } from '@prisma/client';
import type { AppContext } from '../shared/types.js';
import { invariant } from '../shared/errors.js';
import { requireActive, requireModerator } from './policy.service.js';
export class AffiliationService {
  constructor(private readonly ctx: AppContext) {}
  async mine(accountId: string) {
    await requireActive(this.ctx.prisma, accountId);
    return this.ctx.prisma.affiliation.findMany({
      where: { accountId },
      include: { department: true, verificationRequests: { orderBy: { submittedAt: 'desc' } } },
      orderBy: { startYear: 'desc' },
    });
  }
  async create(
    accountId: string,
    input: {
      departmentId: string;
      kind: AffiliationKind;
      institutionalIdentifier?: string;
      startYear: number;
      endYear?: number;
      evidenceRef?: string;
    },
  ) {
    await requireActive(this.ctx.prisma, accountId);
    invariant(
      !input.endYear || input.endYear >= input.startYear,
      400,
      'INVALID_YEARS',
      'End year must not precede start year',
    );
    invariant(
      await this.ctx.prisma.department.findUnique({ where: { id: input.departmentId } }),
      400,
      'INVALID_DEPARTMENT',
      'Department not found',
    );
    const { evidenceRef, ...fields } = input;
    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${accountId + ':' + input.kind + ':' + input.departmentId}))`;
      const duplicate = await tx.affiliation.findFirst({
        where: {
          accountId,
          kind: input.kind,
          departmentId: input.departmentId,
          verificationRequests: { some: { status: { in: ['PENDING', 'APPROVED'] } } },
        },
      });
      invariant(
        !duplicate,
        409,
        'DUPLICATE_AFFILIATION',
        'An active affiliation claim already exists',
      );
      return tx.affiliation.create({
        data: { accountId, ...fields, verificationRequests: { create: { evidenceRef } } },
        include: { verificationRequests: true },
      });
    });
  }
  async pending(reviewerId: string, skip: number, take: number) {
    await requireModerator(this.ctx.prisma, reviewerId);
    return this.ctx.prisma.verificationRequest.findMany({
      where: { status: 'PENDING' },
      include: {
        affiliation: {
          include: {
            department: true,
            account: {
              select: { id: true, email: true, profile: { select: { displayName: true } } },
            },
          },
        },
      },
      orderBy: { submittedAt: 'asc' },
      skip,
      take,
    });
  }
  async review(
    reviewerId: string,
    id: string,
    status: Extract<VerificationStatus, 'APPROVED' | 'REJECTED' | 'REVOKED'>,
    reason: string,
  ) {
    await requireModerator(this.ctx.prisma, reviewerId);
    return this.ctx.prisma.$transaction(async (tx) => {
      const req = await tx.verificationRequest.findUnique({
        where: { id },
        include: { affiliation: true },
      });
      invariant(req, 404, 'REQUEST_NOT_FOUND', 'Verification request not found');
      invariant(
        req.affiliation.accountId !== reviewerId,
        403,
        'SELF_REVIEW',
        'You cannot review your own affiliation',
      );
      if (status === 'APPROVED' && req.affiliation.institutionalIdentifier) {
        const identifier = req.affiliation.institutionalIdentifier.toLowerCase();
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${req.affiliation.kind + ':' + identifier}))`;
        const other = await tx.affiliation.findFirst({
          where: {
            kind: req.affiliation.kind,
            institutionalIdentifier: { equals: identifier, mode: 'insensitive' },
            accountId: { not: req.affiliation.accountId },
            verificationRequests: { some: { status: 'APPROVED', revokedAt: null } },
          },
        });
        invariant(
          !other,
          409,
          'IDENTIFIER_CLAIMED',
          'This institutional identifier is already verified for another account',
        );
      }
      invariant(
        status === 'REVOKED' ? req.status === 'APPROVED' : req.status === 'PENDING',
        409,
        'INVALID_STATE',
        'Review is not allowed in the current state',
      );
      const changed = await tx.verificationRequest.updateMany({
        where: { id, status: req.status },
        data: {
          status,
          reviewerId,
          reviewReason: reason,
          reviewedAt: new Date(),
          revokedAt: status === 'REVOKED' ? new Date() : null,
        },
      });
      invariant(changed.count === 1, 409, 'REVIEW_CONFLICT', 'Request was already reviewed');
      return tx.verificationRequest.findUniqueOrThrow({ where: { id } });
    });
  }
}
