import type { createDatabase } from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import { visibleProfiles } from '../profiles/profile-visibility.js';
import type { ProjectInput, ProjectPatch, ProjectQuery } from './project-validation.js';

const projectRoles = {
  roles: {
    include: {
      skills: { select: { skill: true, isRequired: true } },
      _count: { select: { applications: { where: { status: 'ACCEPTED' } } } },
    },
    orderBy: [{ title: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.ProjectInclude;

type ProjectWithRoles = Prisma.ProjectGetPayload<{ include: typeof projectRoles }>;

export function openProjects(): Prisma.ProjectWhereInput {
  return {
    status: 'OPEN',
    owner: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
  };
}

export class ProjectRepository {
  constructor(private readonly database: ReturnType<typeof createDatabase>) {}

  async list(viewerId: string, { page, limit, q }: ProjectQuery, own = false) {
    const contains = q.replace(/[\\%_]/g, (character) => '\\' + character);
    const match = { contains, mode: 'insensitive' as const };
    const projects = await this.database.project.findMany({
      where: {
        ...(own ? { ownerId: viewerId, status: { not: 'REMOVED' } } : openProjects()),
        ...(q ? { AND: { OR: [{ title: match }, { description: match }, { roles: { some: { title: match } } }] } } : {}),
      },
      include: projectRoles,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
    return this.withOwners(viewerId, projects);
  }

  async detail(viewerId: string, id: string) {
    const project = await this.database.project.findFirst({
      where: { id, status: { not: 'REMOVED' }, OR: [{ ownerId: viewerId }, openProjects()] },
      include: projectRoles,
    });
    return project ? (await this.withOwners(viewerId, [project]))[0] ?? null : null;
  }

  async create(ownerId: string, { roles, ...fields }: ProjectInput) {
    const skills = [...new Set(roles.flatMap((role) => role.skillIds ?? []))];
    if (skills.length > 0 && await this.database.skill.count({ where: { id: { in: skills } } }) !== skills.length) {
      return null;
    }
    const project = await this.database.project.create({
      data: {
        ...fields,
        ownerId,
        roles: { create: roles.map(({ skillIds, ...role }) => ({
          ...role,
          skills: { create: (skillIds ?? []).map((skillId) => ({ skillId })) },
        })) },
      },
      include: projectRoles,
    });
    return (await this.withOwners(ownerId, [project]))[0] ?? null;
  }

  async change(ownerId: string, id: string, fields: ProjectPatch | { status: 'CLOSED' }) {
    const project = await this.database.$transaction(async (tx) => {
      const changed = await tx.project.updateMany({
        where: { id, ownerId, status: 'OPEN' },
        data: fields,
      });
      return changed.count === 1 ? tx.project.findUniqueOrThrow({ where: { id }, include: projectRoles }) : null;
    });
    return project ? (await this.withOwners(ownerId, [project]))[0] ?? null : null;
  }

  private async withOwners(viewerId: string, projects: ProjectWithRoles[]) {
    if (projects.length === 0) return [];
    const ownerIds = [...new Set(projects.map((project) => project.ownerId))];
    const profiles = await this.database.profile.findMany({
      where: { ...visibleProfiles(viewerId), accountId: { in: ownerIds } },
      select: { accountId: true, displayName: true },
    });
    const names = new Map(profiles.map(({ accountId, displayName }) => [accountId, displayName]));
    return projects.map((project) => {
      const displayName = names.get(project.ownerId);
      return {
        ...project,
        owner: { id: project.ownerId, profile: displayName === undefined ? null : { displayName } },
      };
    });
  }
}

export type ProjectAccess = Pick<ProjectRepository, 'list' | 'detail' | 'create' | 'change'>;
