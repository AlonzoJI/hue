import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFERED_KEY, rememberOffered, shouldOfferSignIn } from './offer';
import type { Account } from './types';

const memoryStore = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
};

const signedOut: Account = { status: 'signed-out' };

test('offered to someone signed out who has not seen it', () => {
  assert.equal(shouldOfferSignIn(signedOut, memoryStore()), true);
});

test('offered once: never again after it was shown', () => {
  const store = memoryStore();
  assert.equal(shouldOfferSignIn(signedOut, store), true);
  rememberOffered(store);
  assert.notEqual(store.getItem(OFFERED_KEY), null);
  assert.equal(shouldOfferSignIn(signedOut, store), false);
});

test('not offered when signed in or when accounts are not set up', () => {
  assert.equal(shouldOfferSignIn({ status: 'signed-in', userId: 'u1', email: 'a@hue.test' }, memoryStore()), false);
  assert.equal(shouldOfferSignIn({ status: 'unavailable' }, memoryStore()), false);
});

test('waits while the account is loading', () => {
  assert.equal(shouldOfferSignIn({ status: 'loading' }, memoryStore()), undefined);
});
