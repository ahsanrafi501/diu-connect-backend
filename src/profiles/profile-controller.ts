import type { SessionAccess } from '../auth/session-controller.js';
import { withVerifiedMember } from '../auth/member-handler.js';
import type { ProfileAccess } from './profile-repository.js';
import { profilePatch } from './profile-validation.js';

function profileResponse(profile: Awaited<ReturnType<ProfileAccess['findOwn']>>) {
  return profile && {
    ...profile,
    skills: [],
    interests: [],
    account: { affiliations: [] },
  };
}

export function createProfileHandlers(sessions?: SessionAccess, profiles?: ProfileAccess) {
  return {
    current: withVerifiedMember(sessions, async (_request, response, accountId) => {
      if (!profiles) throw new Error('Profile storage is unavailable.');
      response.status(200).json({ data: profileResponse(await profiles.findOwn(accountId)) });
    }),
    save: withVerifiedMember(sessions, async (request, response, accountId) => {
      const parsed = profilePatch.safeParse(request.body);
      if (!parsed.success) {
        const message = parsed.error.issues[0]?.message ?? 'Profile data is invalid.';
        response.status(400).json({ error: { code: 'INVALID_PROFILE', message } });
        return;
      }
      if (!profiles) throw new Error('Profile storage is unavailable.');
      const profile = await profiles.saveOwn(accountId, parsed.data);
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
