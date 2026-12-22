import { z } from 'zod';

// Coming back from Google or an email link. Supabase sends people to the site root with ?code= on success,
// or with error, error_code and error_description in the query and again in the hash on failure.

const AUTH_PARAM_NAMES = ['code', 'error', 'error_code', 'error_description', 'sb', 'sb_flow_id'] as const;

const authParamsSchema = z.object({
  code: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  error_code: z.string().min(1).optional(),
  error_description: z.string().optional(),
});

export type AuthReturn =
  | { kind: 'none' }
  | { kind: 'code' }
  | { kind: 'error'; reason: 'link-expired' | 'canceled' | 'other' };

export const SIGN_IN_MESSAGES = {
  linkExpired: 'That sign-in link has expired or was already used. Send a new one.',
  canceled: "Sign-in was canceled. You're still using Hue on this browser.",
  other: "Sign-in didn't work. You're still using Hue on this browser. Try again in a moment.",
  otherBrowser: 'That link was opened in a different browser from the one that asked for it. Open it there, or send a new link from here.',
  googleUnavailable: "Google sign-in isn't available right now. Use an email link instead.",
  offline: "Couldn't reach the sign-in service. Check your connection and try again.",
} as const;

const isRouteHash = (hash: string) => hash.startsWith('#/');

const paramsFrom = (url: URL) => {
  const found: Record<string, string> = {};
  if (url.hash && !isRouteHash(url.hash)) {
    new URLSearchParams(url.hash.slice(1)).forEach((value, key) => { found[key] = value; });
  }
  // The query wins over the hash, the same way supabase-js reads it.
  url.searchParams.forEach((value, key) => { found[key] = value; });
  return found;
};

/** What the address says about a sign-in that just came back, if anything. */
export const readAuthReturn = (href: string): AuthReturn => {
  const parsed = authParamsSchema.safeParse(paramsFrom(new URL(href)));
  if (!parsed.success) return { kind: 'error', reason: 'other' };
  const { code, error, error_code: errorCode } = parsed.data;
  if (error || errorCode) {
    if (errorCode === 'otp_expired') return { kind: 'error', reason: 'link-expired' };
    if (error === 'access_denied') return { kind: 'error', reason: 'canceled' };
    return { kind: 'error', reason: 'other' };
  }
  return code ? { kind: 'code' } : { kind: 'none' };
};

export const messageForReturnError = (reason: 'link-expired' | 'canceled' | 'other') => (
  reason === 'link-expired' ? SIGN_IN_MESSAGES.linkExpired
    : reason === 'canceled' ? SIGN_IN_MESSAGES.canceled
    : SIGN_IN_MESSAGES.other
);

/** Where to land after coming back: the route saved before leaving, the route in the address, or Profile. */
export const returnRoute = (href: string, savedRoute: string | null) => {
  if (savedRoute && isRouteHash(savedRoute)) return savedRoute;
  const { hash } = new URL(href);
  return isRouteHash(hash) ? hash : '#/profile';
};

/** The same address without sign-in params, on the given hash route. Pass keepCode while supabase-js still needs it. */
export const cleanAuthParams = (href: string, route: string, { keepCode = false } = {}) => {
  const url = new URL(href);
  AUTH_PARAM_NAMES.forEach(name => { if (!(keepCode && name === 'code')) url.searchParams.delete(name); });
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ''}${route}`;
};

export const hasAuthParams = (href: string) => {
  const params = paramsFrom(new URL(href));
  return AUTH_PARAM_NAMES.some(name => name in params);
};

// The route to come back to is kept in localStorage, not sessionStorage, because an email link opens a new tab.
export const RETURN_ROUTE_KEY = 'hue-signin-return';
const RETURN_ROUTE_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const savedRouteSchema = z.object({ route: z.string().startsWith('#/'), at: z.number() });

export const encodeReturnRoute = (route: string, now: number) => JSON.stringify({ route, at: now });

/** The saved route if it is recent and well formed, otherwise null. */
export const decodeReturnRoute = (saved: string | null, now: number): string | null => {
  if (!saved) return null;
  let json: unknown;
  try {
    json = JSON.parse(saved);
  } catch {
    return null;
  }
  const parsed = savedRouteSchema.safeParse(json);
  return parsed.success && now - parsed.data.at < RETURN_ROUTE_MAX_AGE_MS ? parsed.data.route : null;
};
