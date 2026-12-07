import type { Request, Response } from 'express';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { SessionAccess } from '../auth/session-controller.js';
import { digestSessionToken } from '../auth/session-store.js';
import { UnknownProfileTagError, type ProfileAccess } from '../profiles/profile-repository.js';
import { entityId } from '../shared/validation.js';
import type { ProfileChangeStore } from './profile-change-store.js';

export const profileChangesPath = '/api/v1/mcp/profile-changes';

export function createProfileChangeHandlers(
  sessions: SessionAccess | undefined,
  proposals: Pick<ProfileChangeStore, 'read'>,
  profiles: Pick<ProfileAccess, 'saveOwn'>,
) {
  async function loadProposal(request: Request, response: Response, token: string, consume = false) {
    const id = entityId.safeParse(request.params.id);
    const changes = id.success ? await proposals.read(digestSessionToken(token), id.data, consume) : null;
    if (!changes) {
      response.status(404).json({ error: { code: 'PROPOSAL_NOT_FOUND', message: 'Profile change proposal not found.' } });
    }
    return changes;
  }

  return {
    preview: withVerifiedMember(sessions, async (request, response, _accountId, token) => {
      const changes = await loadProposal(request, response, token);
      if (changes) response.status(200).json({ data: { changes, saved: false } });
    }),
    approve: withVerifiedMember(sessions, async (request, response, accountId, token) => {
      const changes = await loadProposal(request, response, token, true);
      if (!changes) return;

      let profile;
      try {
        profile = await profiles.saveOwn(accountId, changes);
      } catch (error) {
        if (!(error instanceof UnknownProfileTagError)) throw error;
        response.status(400).json({ error: { code: 'INVALID_PROFILE_TAG', message: error.message } });
        return;
      }
      if (!profile) {
        response.status(409).json({ error: { code: 'STALE_PROFILE', message: 'Your profile changed. Request a new proposal.' } });
        return;
      }
      response.status(200).json({ data: { profile, saved: true } });
    }, true),
  };
}
