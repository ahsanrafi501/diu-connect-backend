import type { AppContext } from '../shared/types.js';
import { invariant } from '../shared/errors.js';
import { requireParticipant, eligibleAccountWhere } from './policy.service.js';
import { pagination, pageQuery } from '../shared/validation.js';
import type { z } from 'zod';
export interface ProjectInput {
  title: string;
  description: string;
  stage: string;
  compensationKind: string;
  expiresAt?: string;
  roles: { title: string; capacity: number; expectedHours: number; skillIds?: string[] }[];
}
export type ProjectPatch = Partial<Omit<ProjectInput, 'roles' | 'expiresAt'>> & {
  expiresAt?: string | null;
};
const projectInclude = {
  roles: {
    include: {
      skills: { include: { skill: true } },
      _count: { select: { applications: { where: { status: 'ACCEPTED' as const } } } },
    },
  },
  owner: { select: { id: true, profile: { select: { displayName: true } } } },
} as const;
export class ProjectService {
  constructor(private readonly ctx: AppContext) {}
  private live() {
    return {
      status: 'OPEN' as const,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      owner: eligibleAccountWhere,
    };
  }
  async search(accountId: string, query: z.infer<typeof pageQuery>) {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.project.findMany({
      where: {
        ...this.live(),
        ...(query.q
          ? {
              OR: [
                { title: { contains: query.q, mode: 'insensitive' } },
                { description: { contains: query.q, mode: 'insensitive' } },
                {
                  roles: {
                    some: {
                      OR: [
                        { title: { contains: query.q, mode: 'insensitive' } },
                        {
                          skills: {
                            some: { skill: { name: { contains: query.q, mode: 'insensitive' } } },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
              AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }],
            }
          : {}),
      },
      include: projectInclude,
      ...pagination(query),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }
  async get(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    const project = await this.ctx.prisma.project.findFirst({
      where: { id, OR: [{ ownerId: accountId }, this.live()] },
      include: projectInclude,
    });
    invariant(project, 404, 'PROJECT_NOT_FOUND', 'Project not found');
    return project;
  }
  async create(accountId: string, input: ProjectInput) {
    await requireParticipant(this.ctx.prisma, accountId);
    invariant(input.roles.length > 0, 400, 'ROLE_REQUIRED', 'At least one role is required');
    return this.ctx.prisma.project.create({
      data: {
        ownerId: accountId,
        title: input.title,
        description: input.description,
        stage: input.stage,
        compensationKind: input.compensationKind,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        roles: {
          create: input.roles.map((r) => ({
            title: r.title,
            capacity: r.capacity,
            expectedHours: r.expectedHours,
            skills: { create: [...new Set(r.skillIds ?? [])].map((skillId) => ({ skillId })) },
          })),
        },
      },
      include: projectInclude,
    });
  }
  async update(accountId: string, id: string, input: ProjectPatch) {
    await requireParticipant(this.ctx.prisma, accountId);
    const { title, description, stage, compensationKind, expiresAt } = input;
    invariant(
      [title, description, stage, compensationKind, expiresAt].some((v) => v !== undefined),
      400,
      'EMPTY_PATCH',
      'At least one project field is required',
    );
    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${id}::uuid FOR UPDATE`;
      await requireParticipant(tx, accountId);
      const project = await tx.project.findUnique({
        where: { id },
        select: { ownerId: true, status: true },
      });
      invariant(
        project && project.ownerId === accountId,
        404,
        'PROJECT_NOT_FOUND',
        'Owned project not found',
      );
      invariant(
        project.status === 'OPEN',
        409,
        'PROJECT_CLOSED',
        'Only an open project can be edited',
      );
      return tx.project.update({
        where: { id },
        data: {
          title,
          description,
          stage,
          compensationKind,
          ...(expiresAt !== undefined
            ? { expiresAt: expiresAt === null ? null : new Date(expiresAt) }
            : {}),
        },
        include: projectInclude,
      });
    });
  }
  async mine(accountId: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.project.findMany({
      where: { ownerId: accountId },
      include: projectInclude,
      take: 100,
      orderBy: { createdAt: 'desc' },
    });
  }
  async close(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    const changed = await this.ctx.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${id}::uuid FOR UPDATE`;
      return tx.project.updateMany({
        where: { id, ownerId: accountId, status: 'OPEN' },
        data: { status: 'CLOSED' },
      });
    });
    invariant(changed.count, 404, 'PROJECT_NOT_FOUND', 'Open owned project not found');
    return { id, status: 'CLOSED' };
  }
  async apply(accountId: string, roleId: string, introduction: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.$transaction(async (tx) => {
      const initial = await tx.projectRole.findUnique({
        where: { id: roleId },
        select: { projectId: true },
      });
      invariant(initial, 404, 'ROLE_NOT_FOUND', 'Role not found');
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${initial.projectId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "ProjectRole" WHERE id = ${roleId}::uuid FOR UPDATE`;
      const role = await tx.projectRole.findUnique({
        where: { id: roleId },
        include: { project: true },
      });
      invariant(role, 404, 'ROLE_NOT_FOUND', 'Role not found');
      invariant(
        role.project.ownerId !== accountId,
        400,
        'SELF_APPLICATION',
        'You cannot apply to your own project',
      );
      await requireParticipant(tx, role.project.ownerId);
      invariant(
        role.project.status === 'OPEN' &&
          (!role.project.expiresAt || role.project.expiresAt > new Date()),
        409,
        'PROJECT_CLOSED',
        'Project is closed or expired',
      );
      const accepted = await tx.projectApplication.count({
        where: { projectRoleId: roleId, status: 'ACCEPTED' },
      });
      invariant(accepted < role.capacity, 409, 'ROLE_FULL', 'Role is full');
      return tx.projectApplication.create({
        data: { projectRoleId: roleId, applicantId: accountId, introduction },
      });
    });
  }
  async applications(accountId: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.projectApplication.findMany({
      where: { OR: [{ applicantId: accountId }, { role: { project: { ownerId: accountId } } }] },
      include: {
        role: { include: { project: { select: { id: true, title: true, ownerId: true } } } },
        applicant: { select: { id: true, profile: { select: { displayName: true } } } },
      },
      take: 100,
      orderBy: { appliedAt: 'desc' },
    });
  }
  async withdraw(accountId: string, id: string) {
    await requireParticipant(this.ctx.prisma, accountId);
    const x = await this.ctx.prisma.projectApplication.updateMany({
      where: { id, applicantId: accountId, status: 'PENDING' },
      data: { status: 'WITHDRAWN', decidedAt: new Date() },
    });
    invariant(x.count, 409, 'INVALID_STATE', 'Pending application not found');
    return { id, status: 'WITHDRAWN' };
  }
  async decide(accountId: string, id: string, decision: 'ACCEPTED' | 'DECLINED') {
    await requireParticipant(this.ctx.prisma, accountId);
    return this.ctx.prisma.$transaction(async (tx) => {
      const initial = await tx.projectApplication.findUnique({
        where: { id },
        include: { role: { select: { projectId: true } } },
      });
      invariant(initial, 404, 'APPLICATION_NOT_FOUND', 'Application not found');
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${initial.role.projectId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "ProjectRole" WHERE id=${initial.projectRoleId}::uuid FOR UPDATE`;
      const app = await tx.projectApplication.findUniqueOrThrow({
        where: { id },
        include: { role: { include: { project: true } } },
      });
      invariant(
        app.role.project.ownerId === accountId,
        403,
        'NOT_OWNER',
        'Only the project owner can decide applications',
      );
      invariant(app.status === 'PENDING', 409, 'INVALID_STATE', 'Application is no longer pending');
      if (decision === 'ACCEPTED') {
        await requireParticipant(tx, app.applicantId);
        await requireParticipant(tx, accountId);
        invariant(
          app.role.project.status === 'OPEN' &&
            (!app.role.project.expiresAt || app.role.project.expiresAt > new Date()),
          409,
          'PROJECT_CLOSED',
          'Project is closed or expired',
        );
        const count = await tx.projectApplication.count({
          where: { projectRoleId: app.projectRoleId, status: 'ACCEPTED' },
        });
        invariant(count < app.role.capacity, 409, 'ROLE_FULL', 'Role capacity has been reached');
      }
      const changed = await tx.projectApplication.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: decision, decidedAt: new Date() },
      });
      invariant(changed.count, 409, 'DECISION_CONFLICT', 'Application was changed');
      return tx.projectApplication.findUniqueOrThrow({ where: { id } });
    });
  }
}
