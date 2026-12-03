export const sessionCookieName = 'diu_session';
export const sessionTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function sessionCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
}

export function readSessionCookie(cookieHeader: string | undefined): string | undefined {
  const prefix = sessionCookieName + '=';
  const matches = cookieHeader?.split(';').map((part) => part.trim())
    .filter((part) => part.startsWith(prefix));
  if (matches?.length !== 1) return undefined;
  const token = matches[0]?.slice(prefix.length);
  return token && sessionTokenPattern.test(token) ? token : undefined;
}
