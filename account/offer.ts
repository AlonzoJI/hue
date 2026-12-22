import type { Account } from './types';

// The sign-in offer on the completion screen shows once per browser, ever.

export const OFFERED_KEY = 'hue-signin-offered';

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

/** Undefined while the account is still loading, so the decision waits for it. */
export const shouldOfferSignIn = (account: Account, store: KeyValueStore): boolean | undefined => {
  if (account.status === 'loading') return undefined;
  if (account.status !== 'signed-out') return false;
  return store.getItem(OFFERED_KEY) === null;
};

export const rememberOffered = (store: KeyValueStore) => {
  store.setItem(OFFERED_KEY, new Date().toISOString());
};
