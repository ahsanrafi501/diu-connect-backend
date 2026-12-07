import type { Response } from 'express';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { entityId } from '../shared/validation.js';
import type { ProjectAccess } from './project-repository.js';
import { projectInput, projectPatch, projectQuery } from './project-validation.js';

function invalid(response: Response, message: string): void {
  response.status(400).json({ error: { code: 'INVALID_PROJECT', message } });
}

function notFound(response: Response): void {
  response.status(404).json({ error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' } });
}

export function createProjectHandlers(sessions?: SessionAccess, projects?: ProjectAccess) {
  const list = (own: boolean) => withVerifiedMember(sessions, async (request, response, viewerId) => {
    const query = projectQuery.safeParse(request.query);
    if (!query.success) return invalid(response, 'Check the search term, page and limit.');
    if (!projects) throw new Error('Project storage is unavailable.');
    response.status(200).json({ data: await projects.list(viewerId, query.data, own) });
  });

  const change = (close: boolean) => withVerifiedMember(sessions, async (request, response, ownerId) => {
    const id = entityId.safeParse(request.params.id);
    if (!id.success) return invalid(response, 'Enter a valid project ID.');
    const patch = close ? undefined : projectPatch.safeParse(request.body);
    if (patch && !patch.success) return invalid(response, patch.error.issues[0]?.message ?? 'Check the project fields.');
    if (!projects) throw new Error('Project storage is unavailable.');
    const project = await projects.change(ownerId, id.data, patch ? patch.data : { status: 'CLOSED' });
    if (!project) return notFound(response);
    response.status(200).json({ data: project });
  }, true);

  return {
    list: list(false),
    mine: list(true),
    update: change(false),
    close: change(true),
    detail: withVerifiedMember(sessions, async (request, response, viewerId) => {
      const id = entityId.safeParse(request.params.id);
      if (!id.success) return invalid(response, 'Enter a valid project ID.');
      if (!projects) throw new Error('Project storage is unavailable.');
      const project = await projects.detail(viewerId, id.data);
      if (!project) return notFound(response);
      response.status(200).json({ data: project });
    }),
    create: withVerifiedMember(sessions, async (request, response, ownerId) => {
      const body = projectInput.safeParse(request.body);
      if (!body.success) return invalid(response, body.error.issues[0]?.message ?? 'Check the project fields.');
      if (!projects) throw new Error('Project storage is unavailable.');
      const project = await projects.create(ownerId, body.data);
      if (!project) return invalid(response, 'Choose role skills from the catalog.');
      response.status(201).json({ data: project });
    }, true),
  };
}
