import type { SessionAccess } from '../auth/session-controller.js';
import { withVerifiedMember } from '../auth/member-handler.js';
import { entityId } from '../shared/validation.js';
import { UnknownProfileTagError, type ProfileAccess } from './profile-repository.js';
import { profilePatch, profileSearch } from './profile-validation.js';

function profileResponse(profile: NonNullable<Awaited<ReturnType<ProfileAccess['findOwn']>>>) {
  return {
    ...profile,
    account: { affiliations: [] },
  };
}

export function createProfileHandlers(sessions?: SessionAccess, profiles?: ProfileAccess) {
  return {
    catalog: withVerifiedMember(sessions, async (_request, response) => {
      if (!profiles) throw new Error('Profile catalog is unavailable.');
      response.status(200).json({ data: await profiles.catalog() });
    }),
    current: withVerifiedMember(sessions, async (_request, response, accountId) => {
      if (!profiles) throw new Error('Profile storage is unavailable.');
      const profile = await profiles.findOwn(accountId);
      response.status(200).json({ data: profile ? profileResponse(profile) : null });
    }),
    search: withVerifiedMember(sessions, async (request, response, accountId) => {
      const query = profileSearch.safeParse(request.query);
      if (!query.success) {
        response.status(400).json({ error: { code: 'INVALID_PROFILE_QUERY', message: 'Check the search term, page and limit.' } });
        return;
      }
      if (!profiles) throw new Error('Profile storage is unavailable.');
      const results = await profiles.searchVisible(accountId, query.data);
      response.status(200).json({ data: results.map(profileResponse) });
    }),
    detail: withVerifiedMember(sessions, async (request, response, accountId) => {
      const target = entityId.safeParse(request.params.accountId);
      if (!target.success) {
        response.status(400).json({ error: { code: 'INVALID_PROFILE_ID', message: 'Enter a valid account ID.' } });
        return;
      }
      if (!profiles) throw new Error('Profile storage is unavailable.');
      const profile = await profiles.findVisible(accountId, target.data);
      if (!profile) {
        response.status(404).json({ error: { code: 'PROFILE_NOT_FOUND', message: 'Profile not found.' } });
        return;
      }
      response.status(200).json({ data: profileResponse(profile) });
    }),
    save: withVerifiedMember(sessions, async (request, response, accountId) => {
      const parsed = profilePatch.safeParse(request.body);
      if (!parsed.success) {
        const message = parsed.error.issues[0]?.message ?? 'Profile data is invalid.';
        response.status(400).json({ error: { code: 'INVALID_PROFILE', message } });
        return;
      }
      if (!profiles) throw new Error('Profile storage is unavailable.');
      let profile;
      try {
        profile = await profiles.saveOwn(accountId, parsed.data);
      } catch (error) {
        if (!(error instanceof UnknownProfileTagError)) throw error;
        response.status(400).json({ error: { code: 'INVALID_PROFILE_TAG', message: error.message } });
        return;
      }
      if (!profile) {
        response.status(409).json({
          error: { code: 'STALE_PROFILE', message: 'Reload your profile before saving again.' },
        });
        return;
      }
      response.status(200).json({ data: profileResponse(profile) });
    }, true),
  };
}
