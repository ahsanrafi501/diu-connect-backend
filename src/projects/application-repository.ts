import type { z } from 'zod';
import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import { visibleProfiles } from '../profiles/profile-visibility.js';
import type { pageQuery } from '../shared/validation.js';

type RoleForApplication = {
  capacity: number;
  ownerId: string;
  status: string;
  expiresAt: Date | null;
  ownerVerifiedAt: Date | null;
};

export class ApplicationError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

async function lockRole(tx: Prisma.TransactionClient, roleId: string) {
  // Serialize decisions for a role and make them wait for concurrent project closure.
  const [role] = await tx.$queryRaw<RoleForApplication[]>`
    SELECT r."capacity", p."ownerId", p."status", p."expiresAt", a."emailVerifiedAt" AS "ownerVerifiedAt"
    FROM "ProjectRole" r
    JOIN "Project" p ON p."id" = r."projectId"
    JOIN "Account" a ON a."id" = p."ownerId"
    WHERE r."id" = ${roleId}::uuid
      AND a."status" = 'ACTIVE'
    FOR UPDATE OF r FOR SHARE OF p
  `;
  return role;
}

async function requireOpening(tx: Prisma.TransactionClient, roleId: string, role: RoleForApplication) {
  if (role.status !== 'OPEN' || (role.expiresAt && role.expiresAt.getTime() <= Date.now())) {
    throw new ApplicationError(409, 'PROJECT_CLOSED', 'This project is closed or has expired.');
  }
  const filled = await tx.projectApplication.count({ where: { projectRoleId: roleId, status: 'ACCEPTED' } });
  if (filled >= role.capacity) throw new ApplicationError(409, 'ROLE_FULL', 'This role has no openings.');
}

export class ApplicationRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  async list(viewerId: string, { page, limit }: z.infer<typeof pageQuery>) {
    const applications = await this.database.projectApplication.findMany({
      where: {
        role: { project: { status: { not: 'REMOVED' } } },
        OR: [{ applicantId: viewerId }, { role: { project: { ownerId: viewerId } } }],
      },
      include: { role: { include: { project: { select: { id: true, title: true, ownerId: true } } } } },
      orderBy: [{ appliedAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
    if (applications.length === 0) return [];
    const applicants = await this.database.profile.findMany({
      where: { ...visibleProfiles(viewerId), accountId: { in: applications.map(({ applicantId }) => applicantId) } },
      select: { accountId: true, displayName: true },
    });
    const names = new Map(applicants.map(({ accountId, displayName }) => [accountId, displayName]));
    return applications.map((application) => {
      const displayName = names.get(application.applicantId);
      return {
        ...application,
        applicant: { id: application.applicantId, profile: displayName === undefined ? null : { displayName } },
      };
    });
  }

  apply(applicantId: string, roleId: string, introduction: string) {
    return this.database.$transaction(async (tx) => {
      const role = await lockRole(tx, roleId);
      if (!role?.ownerVerifiedAt) throw new ApplicationError(404, 'ROLE_NOT_FOUND', 'Project role not found.');
      if (role.ownerId === applicantId) {
        throw new ApplicationError(400, 'OWN_PROJECT', 'You cannot apply to your own project.');
      }
      await requireOpening(tx, roleId, role);
      const [created] = await tx.projectApplication.createManyAndReturn({
        data: { applicantId, projectRoleId: roleId, introduction },
        skipDuplicates: true,
      });
      if (!created) throw new ApplicationError(409, 'APPLICATION_EXISTS', 'You have already applied to this role.');
      return created;
    });
  }

  async withdraw(applicantId: string, id: string) {
    const [changed] = await this.database.projectApplication.updateManyAndReturn({
      where: { id, applicantId, status: 'PENDING' },
      data: { status: 'WITHDRAWN', decidedAt: new Date() },
    });
    if (!changed) throw new ApplicationError(404, 'APPLICATION_NOT_FOUND', 'Pending application not found.');
    return changed;
  }

  decide(ownerId: string, id: string, decision: 'ACCEPTED' | 'DECLINED') {
    return this.database.$transaction(async (tx) => {
      const application = await tx.projectApplication.findFirst({
        where: { id, role: { project: { ownerId } } },
        select: { projectRoleId: true, status: true },
      });
      if (!application) throw new ApplicationError(404, 'APPLICATION_NOT_FOUND', 'Application not found.');
      if (application.status !== 'PENDING') {
        throw new ApplicationError(409, 'APPLICATION_NOT_PENDING', 'The application is no longer pending.');
      }
      const role = await lockRole(tx, application.projectRoleId);
      if (!role || role.ownerId !== ownerId) {
        throw new ApplicationError(404, 'APPLICATION_NOT_FOUND', 'Application not found.');
      }
      if (decision === 'ACCEPTED') await requireOpening(tx, application.projectRoleId, role);
      const [changed] = await tx.projectApplication.updateManyAndReturn({
        where: { id, status: 'PENDING', ...(decision === 'ACCEPTED' ? { applicant: { status: 'ACTIVE', emailVerifiedAt: { not: null } } } : {}) },
        data: { status: decision, decidedAt: new Date() },
      });
      if (!changed) throw new ApplicationError(409, 'APPLICATION_UNAVAILABLE', 'The application can no longer be decided.');
      return changed;
    });
  }
}

export type ApplicationAccess = Pick<ApplicationRepository, 'apply' | 'list' | 'withdraw' | 'decide'>;
