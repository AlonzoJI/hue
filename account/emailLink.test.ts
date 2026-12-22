import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEmail, emailLinkErrorText, secondsUntilResend } from './emailLink';
import { DEVICE_SETTING_KEYS, clearDeviceSettings } from './deviceSettings';

test('email addresses are checked before sending', () => {
  assert.deepEqual(checkEmail('  Ana@Example.com '), { ok: true, email: 'ana@example.com' });
  assert.equal(checkEmail('').ok, false);
  assert.equal(checkEmail('ana@').ok, false);
  assert.equal(checkEmail('ana example.com').ok, false);
});

test('the 60 second wait is counted kindly', () => {
  assert.equal(secondsUntilResend(null, 0), 0);
  assert.equal(secondsUntilResend(0, 15_000), 45);
  assert.equal(secondsUntilResend(0, 61_000), 0);
});

test('rate limit errors say how long to wait', () => {
  const tooSoon = { code: 'over_email_send_rate_limit', status: 429, message: 'For security purposes, you can only request this after 42 seconds.' };
  assert.equal(emailLinkErrorText(tooSoon), 'You can send another link in 42 seconds.');
  assert.match(emailLinkErrorText({ code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded' }), /Wait a few minutes/);
  assert.match(emailLinkErrorText({ code: 'over_request_rate_limit', status: 429 }), /Wait a few minutes/);
});

test('network failures and unknown errors get plain messages', () => {
  assert.match(emailLinkErrorText(new TypeError('Failed to fetch')), /connection/);
  assert.equal(emailLinkErrorText({ code: 'unexpected_failure', status: 500 }), "Couldn't send the link. Try again in a moment.");
});

test('sign-out clears the learner settings kept in this browser', () => {
  const removed: string[] = [];
  clearDeviceSettings({ removeItem: key => { removed.push(key); } });
  assert.deepEqual(removed, [...DEVICE_SETTING_KEYS]);
  assert.deepEqual(removed, ['hue-username', 'hue-language', 'hue-background', 'hue-proficiency', 'hue-settings-at']);
});
