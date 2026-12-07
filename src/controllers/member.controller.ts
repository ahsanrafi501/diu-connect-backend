import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { AppContext } from '../shared/types.js';
import type { Services } from '../services/index.js';
import { id, pageQuery, profilePatchSchema, pagination } from '../shared/validation.js';
import {
  affiliationSchema,
  projectSchema,
  projectPatchSchema,
  opportunitySchema,
  opportunityPatchSchema,
  reportSchema,
} from './schemas.js';
import { requireActive } from '../services/policy.service.js';
export function memberControllers(ctx: AppContext, s: Services): Record<string, RequestHandler> {
  const owner = (req: Parameters<RequestHandler>[0]) => req.principal!.accountId;
  const param = (req: Parameters<RequestHandler>[0]) => id.parse(req.params.id);
  const query = (req: Parameters<RequestHandler>[0]) => pageQuery.parse(req.query);
  const page = (req: Parameters<RequestHandler>[0]) => {
    const q = query(req);
    return pagination(q);
  };
  return {
    catalog: async (req, res) => {
      await requireActive(ctx.prisma, owner(req));
      const q = query(req).q;
      const [departments, skills, interests] = await Promise.all([
        s.catalog.departments(),
        s.catalog.skills(q),
        s.catalog.interests(q),
      ]);
      res.json({ data: { departments, skills, interests } });
    },
    ownProfile: async (req, res) => {
      res.json({ data: await s.profile.own(owner(req)) });
    },
    updateProfile: async (req, res) => {
      res.json({ data: await s.profile.updateOwn(owner(req), profilePatchSchema.parse(req.body)) });
    },
    profiles: async (req, res) => {
      res.json({ data: await s.profile.search(owner(req), query(req)) });
    },
    profile: async (req, res) => {
      res.json({ data: await s.profile.get(owner(req), param(req)) });
    },
    affiliations: async (req, res) => {
      res.json({ data: await s.affiliation.mine(owner(req)) });
    },
    createAffiliation: async (req, res) => {
      res
        .status(201)
        .json({ data: await s.affiliation.create(owner(req), affiliationSchema.parse(req.body)) });
    },
    projects: async (req, res) => {
      res.json({ data: await s.project.search(owner(req), query(req)) });
    },
    ownProjects: async (req, res) => {
      res.json({ data: await s.project.mine(owner(req)) });
    },
    project: async (req, res) => {
      res.json({ data: await s.project.get(owner(req), param(req)) });
    },
    createProject: async (req, res) => {
      res
        .status(201)
        .json({ data: await s.project.create(owner(req), projectSchema.parse(req.body)) });
    },
    updateProject: async (req, res) => {
      res.json({
        data: await s.project.update(owner(req), param(req), projectPatchSchema.parse(req.body)),
      });
    },
    closeProject: async (req, res) => {
      res.json({ data: await s.project.close(owner(req), param(req)) });
    },
    apply: async (req, res) => {
      const x = z
        .object({ introduction: z.string().trim().min(20).max(3000) })
        .strict()
        .parse(req.body);
      res.status(201).json({ data: await s.project.apply(owner(req), param(req), x.introduction) });
    },
    applications: async (req, res) => {
      res.json({ data: await s.project.applications(owner(req)) });
    },
    withdraw: async (req, res) => {
      res.json({ data: await s.project.withdraw(owner(req), param(req)) });
    },
    decide: async (req, res) => {
      const x = z
        .object({ decision: z.enum(['ACCEPTED', 'DECLINED']) })
        .strict()
        .parse(req.body);
      res.json({ data: await s.project.decide(owner(req), param(req), x.decision) });
    },
    opportunities: async (req, res) => {
      res.json({ data: await s.opportunity.search(owner(req), query(req)) });
    },
    opportunity: async (req, res) => {
      res.json({ data: await s.opportunity.get(owner(req), param(req)) });
    },
    createOpportunity: async (req, res) => {
      res
        .status(201)
        .json({ data: await s.opportunity.create(owner(req), opportunitySchema.parse(req.body)) });
    },
    updateOpportunity: async (req, res) => {
      res.json({
        data: await s.opportunity.update(
          owner(req),
          param(req),
          opportunityPatchSchema.parse(req.body),
        ),
      });
    },
    closeOpportunity: async (req, res) => {
      res.json({ data: await s.opportunity.close(owner(req), param(req)) });
    },
    saveOpportunity: async (req, res) => {
      res.json({ data: await s.opportunity.save(owner(req), param(req)) });
    },
    unsaveOpportunity: async (req, res) => {
      res.json({ data: await s.opportunity.unsave(owner(req), param(req)) });
    },
    savedOpportunities: async (req, res) => {
      res.json({ data: await s.opportunity.saved(owner(req)) });
    },
    connections: async (req, res) => {
      const { skip, take } = page(req);
      res.json({ data: await s.connection.mine(owner(req), skip, take) });
    },
    requestConnection: async (req, res) => {
      const x = z.object({ recipientId: id }).strict().parse(req.body);
      res.status(201).json({ data: await s.connection.request(owner(req), x.recipientId) });
    },
    respondConnection: async (req, res) => {
      const x = z
        .object({ decision: z.enum(['ACCEPTED', 'REJECTED']) })
        .strict()
        .parse(req.body);
      res.json({ data: await s.connection.respond(owner(req), param(req), x.decision) });
    },
    removeConnection: async (req, res) => {
      res.json({ data: await s.connection.remove(owner(req), param(req)) });
    },
    messages: async (req, res) => {
      const { skip, take } = page(req);
      res.json({ data: await s.connection.messages(owner(req), param(req), skip, take) });
    },
    sendMessage: async (req, res) => {
      const x = z
        .object({ body: z.string().trim().min(1).max(5000) })
        .strict()
        .parse(req.body);
      res.status(201).json({ data: await s.connection.send(owner(req), param(req), x.body) });
    },
    report: async (req, res) => {
      res
        .status(201)
        .json({ data: await s.moderation.report(owner(req), reportSchema.parse(req.body)) });
    },
    verificationQueue: async (req, res) => {
      const { skip, take } = page(req);
      res.json({ data: await s.affiliation.pending(owner(req), skip, take) });
    },
    reviewVerification: async (req, res) => {
      const x = z
        .object({
          decision: z.enum(['APPROVED', 'REJECTED', 'REVOKED']),
          reason: z.string().trim().min(10).max(2000),
        })
        .strict()
        .parse(req.body);
      res.json({ data: await s.affiliation.review(owner(req), param(req), x.decision, x.reason) });
    },
    reports: async (req, res) => {
      const { skip, take } = page(req);
      res.json({ data: await s.moderation.list(owner(req), skip, take) });
    },
    moderate: async (req, res) => {
      const x = z
        .object({
          type: z.enum(['NO_ACTION', 'REMOVE_CONTENT', 'SUSPEND_ACCOUNT']),
          notes: z.string().trim().min(10).max(3000),
        })
        .strict()
        .parse(req.body);
      res.json({ data: await s.moderation.decide(owner(req), param(req), x.type, x.notes) });
    },
  };
}
