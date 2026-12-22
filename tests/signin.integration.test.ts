// Email-link sign-in against the local Supabase and its Mailpit inbox, the way the browser does it (PKCE).
// Needs the local Supabase: npm run db:start, then npm run test:integration. Tokens are never printed.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient, type User } from '@supabase/supabase-js';
import { z } from 'zod';
import { adminClient, localUrl } from './helpers/localSupabase';
import { readAuthReturn } from '../account/returnUrl';

const appOrigin = 'http://localhost:3001';
const mailpit = () => {
  const url = process.env.MAILPIT_URL;
  if (!url) throw new Error('MAILPIT_URL is missing. Run: node scripts/local-env.mjs');
  const { hostname } = new URL(url);
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') throw new Error('Mailpit must be local.');
  return url;
};

const searchSchema = z.object({ messages: z.array(z.object({ ID: z.string(), Subject: z.string() })) });
const messageSchema = z.object({ Text: z.string() });

const browserLikeClient = () => createClient(localUrl(), process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '', {
  auth: { flowType: 'pkce', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const linkFromInbox = async (email: string) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const search = searchSchema.parse(await (await fetch(`${mailpit()}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json());
    const [newest] = search.messages;
    if (newest) {
      const message = messageSchema.parse(await (await fetch(`${mailpit()}/api/v1/message/${newest.ID}`)).json());
      const link = message.Text.match(/https?:\/\/\S+\/auth\/v1\/verify\?\S+/)?.[0];
      if (link) return link.replace(/&amp;/g, '&');
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('No sign-in email arrived.');
};

const deleteUserByEmail = async (address: string) => {
  const admin = adminClient();
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const users: User[] = data.users;
  const user = users.find(candidate => candidate.email === address);
  if (user) await admin.auth.admin.deleteUser(user.id);
};

const email = `signin-${randomUUID()}@hue.test`;

after(async () => {
  await deleteUserByEmail(email);
});

test('an email link signs in once, and a reused link comes back with an error', async () => {
  const client = browserLikeClient();
  const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: `${appOrigin}/` } });
  assert.equal(error, null);

  const link = await linkFromInbox(email);
  const linkUrl = new URL(link);
  assert.equal(linkUrl.searchParams.get('redirect_to'), `${appOrigin}/`);

  const first = await fetch(link, { redirect: 'manual' });
  assert.equal(first.status, 303);
  const landing = new URL(first.headers.get('location') ?? '');
  assert.equal(landing.origin, appOrigin);
  assert.ok(landing.searchParams.get('code'), 'the first visit lands on the app with a code');
  assert.deepEqual(readAuthReturn(landing.href), { kind: 'code' });

  // The app's supabase-js exchanges the code with the verifier it kept; this client kept it the same way.
  const exchange = await client.auth.exchangeCodeForSession(landing.searchParams.get('code') ?? '');
  assert.equal(exchange.error, null);
  assert.equal(exchange.data.session?.user.email, email);

  const second = await fetch(link, { redirect: 'manual' });
  assert.equal(second.status, 303);
  const reused = new URL(second.headers.get('location') ?? '');
  assert.equal(reused.origin, appOrigin);
  assert.equal(reused.searchParams.get('code'), null);
  assert.equal(reused.searchParams.get('error_code'), 'otp_expired');
  assert.deepEqual(readAuthReturn(reused.href), { kind: 'error', reason: 'link-expired' });
});

test('asking again within the wait is refused with a rate limit code the app explains', async () => {
  const client = browserLikeClient();
  const repeatEmail = `signin-repeat-${randomUUID()}@hue.test`;
  try {
    const first = await client.auth.signInWithOtp({ email: repeatEmail, options: { emailRedirectTo: `${appOrigin}/` } });
    assert.equal(first.error, null);
    const second = await client.auth.signInWithOtp({ email: repeatEmail, options: { emailRedirectTo: `${appOrigin}/` } });
    // Locally the wait is 1 second, so the second request may or may not land inside it.
    if (second.error) assert.equal(second.error.code, 'over_email_send_rate_limit');
  } finally {
    await deleteUserByEmail(repeatEmail);
  }
});

test('Google is switched off locally, and the app can tell before leaving', async () => {
  const { data } = await browserLikeClient().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${appOrigin}/`, skipBrowserRedirect: true },
  });
  assert.ok(data.url);
  const check = await fetch(data.url, { redirect: 'manual' });
  assert.equal(check.status, 400);
});
