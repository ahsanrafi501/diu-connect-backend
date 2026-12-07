import type { AppContext } from '../shared/types.js';
export class CatalogService {
  constructor(private readonly ctx: AppContext) {}
  departments() {
    return this.ctx.prisma.department.findMany({ orderBy: { name: 'asc' }, take: 200 });
  }
  skills(q?: string) {
    return this.ctx.prisma.skill.findMany({
      where: q ? { name: { contains: q, mode: 'insensitive' } } : {},
      orderBy: { name: 'asc' },
      take: 100,
    });
  }
  interests(q?: string) {
    return this.ctx.prisma.interest.findMany({
      where: q ? { name: { contains: q, mode: 'insensitive' } } : {},
      orderBy: { name: 'asc' },
      take: 100,
    });
  }
}
