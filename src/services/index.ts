import type { AppContext } from '../shared/types.js';
import { AuthService } from './auth.service.js';
import { ProfileService } from './profile.service.js';
import { CatalogService } from './catalog.service.js';
import { AffiliationService } from './affiliation.service.js';
import { ProjectService } from './project.service.js';
import { OpportunityService } from './opportunity.service.js';
import { ConnectionService } from './connection.service.js';
import { ModerationService } from './moderation.service.js';
export function createServices(ctx: AppContext) {
  return {
    auth: new AuthService(ctx),
    profile: new ProfileService(ctx),
    catalog: new CatalogService(ctx),
    affiliation: new AffiliationService(ctx),
    project: new ProjectService(ctx),
    opportunity: new OpportunityService(ctx),
    connection: new ConnectionService(ctx),
    moderation: new ModerationService(ctx),
  };
}
export type Services = ReturnType<typeof createServices>;
