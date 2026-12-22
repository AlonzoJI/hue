import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SIGN_IN_MESSAGES, cleanAuthParams, decodeReturnRoute, encodeReturnRoute, hasAuthParams, messageForReturnError,
  readAuthReturn, returnRoute,
} from './returnUrl';

const origin = 'http://localhost:3001';
// The exact shape local Supabase sends back for a reused email link: the error in the query and again in the hash.
const reusedLink = `${origin}/?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=`;

test('a plain page load is not a sign-in return', () => {
  assert.deepEqual(readAuthReturn(`${origin}/#/practice`), { kind: 'none' });
  assert.equal(hasAuthParams(`${origin}/#/profile`), false);
  assert.equal(hasAuthParams(`${origin}/`), false);
});

test('a code from Google or an email link', () => {
  assert.deepEqual(readAuthReturn(`${origin}/?code=abc123`), { kind: 'code' });
  assert.equal(hasAuthParams(`${origin}/?code=abc123`), true);
});

test('an expired or reused email link', () => {
  assert.deepEqual(readAuthReturn(reusedLink), { kind: 'error', reason: 'link-expired' });
  assert.equal(messageForReturnError('link-expired'), 'That sign-in link has expired or was already used. Send a new one.');
});

test('an error only in the hash still counts', () => {
  assert.deepEqual(readAuthReturn(`${origin}/#error=access_denied&error_code=otp_expired`), { kind: 'error', reason: 'link-expired' });
});

test('a canceled Google sign-in', () => {
  const href = `${origin}/?error=access_denied&error_description=The+user+denied+access`;
  assert.deepEqual(readAuthReturn(href), { kind: 'error', reason: 'canceled' });
  assert.equal(messageForReturnError('canceled'), "Sign-in was canceled. You're still using Hue on this browser.");
});

test('any other error gets a plain message', () => {
  const href = `${origin}/?error=server_error&error_code=unexpected_failure&error_description=Database+error`;
  assert.deepEqual(readAuthReturn(href), { kind: 'error', reason: 'other' });
  assert.equal(messageForReturnError('other'), SIGN_IN_MESSAGES.other);
  // Empty values do not pass the schema, and are treated as an unknown error rather than ignored.
  assert.deepEqual(readAuthReturn(`${origin}/?error=`), { kind: 'error', reason: 'other' });
});

test('cleaning removes sign-in params and puts the route back', () => {
  assert.equal(cleanAuthParams(reusedLink, '#/profile'), '/#/profile');
  assert.equal(cleanAuthParams(`${origin}/?code=abc&sb_flow_id=x#/history`, '#/history'), '/#/history');
  assert.equal(cleanAuthParams(`${origin}/?keep=1&code=abc`, '#/practice'), '/?keep=1#/practice');
});

test('cleaning can leave the code for supabase-js', () => {
  assert.equal(cleanAuthParams(`${origin}/?code=abc`, '#/profile', { keepCode: true }), '/?code=abc#/profile');
});

test('the route to return to: saved, then the address, then Profile', () => {
  assert.equal(returnRoute(reusedLink, '#/journey'), '#/journey');
  assert.equal(returnRoute(`${origin}/?code=abc#/history`, null), '#/history');
  assert.equal(returnRoute(reusedLink, null), '#/profile');
  assert.equal(returnRoute(reusedLink, 'javascript:alert(1)'), '#/profile');
});

test('a saved route is only used while recent and well formed', () => {
  const now = 1_000_000_000;
  assert.equal(decodeReturnRoute(encodeReturnRoute('#/profile', now), now + 60_000), '#/profile');
  assert.equal(decodeReturnRoute(encodeReturnRoute('#/profile', now), now + 3 * 60 * 60 * 1000), null);
  assert.equal(decodeReturnRoute('not json', now), null);
  assert.equal(decodeReturnRoute(JSON.stringify({ route: 'https://elsewhere.test', at: now }), now), null);
  assert.equal(decodeReturnRoute(null, now), null);
});
