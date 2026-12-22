import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Account } from './types';
import { runAccountGone, runBeforeSignOut, signOutLosesData, type SignOutCheck } from './lifecycle';
import { clearDeviceSettings } from './deviceSettings';
import { emailLinkErrorText } from './emailLink';
import {
  type AuthReturn, RETURN_ROUTE_KEY, SIGN_IN_MESSAGES, cleanAuthParams, decodeReturnRoute, encodeReturnRoute,
  hasAuthParams, messageForReturnError, readAuthReturn, returnRoute,
} from './returnUrl';

export interface AccountNotice {
  message: string;
}

export type SignOutState =
  | { step: 'idle' }
  | { step: 'checking' }
  /** Signing out would remove something that exists only on this browser. The person decides. */
  | { step: 'unsynced'; check: SignOutCheck }
  | { step: 'signing-out' };

export type SendEmailLinkResult = { ok: true } | { ok: false; message: string };

export interface AccountApi {
  account: Account;
  /** Leaves for Google and comes back to the given hash route, or the current one. False when it could not start. */
  signInWithGoogle: (returnTo?: string) => Promise<boolean>;
  /** Pass an address already checked with checkEmail from account/emailLink.ts. */
  sendEmailLink: (email: string, returnTo?: string) => Promise<SendEmailLinkResult>;
  /** Signs out, unless some sessions have not reached the account yet; then signOutState says how many. */
  signOut: () => Promise<void>;
  /** After the unsynced warning: sign out anyway. */
  confirmSignOut: () => Promise<void>;
  /** After the unsynced warning: stay signed in. */
  cancelSignOut: () => void;
  signOutState: SignOutState;
  /** A message about the last sign-in attempt, for example an expired link. */
  notice: AccountNotice | null;
  dismissNotice: () => void;
}

const noAccounts = async () => { throw new Error('Accounts are not set up in this build.'); };

const AccountContext = createContext<AccountApi>({
  account: { status: 'unavailable' },
  signInWithGoogle: noAccounts,
  sendEmailLink: noAccounts,
  signOut: noAccounts,
  confirmSignOut: noAccounts,
  cancelSignOut: () => {},
  signOutState: { step: 'idle' },
  notice: null,
  dismissNotice: () => {},
});

const saveReturnRoute = (route: string) => localStorage.setItem(RETURN_ROUTE_KEY, encodeReturnRoute(route, Date.now()));

const takeReturnRoute = () => {
  const saved = localStorage.getItem(RETURN_ROUTE_KEY);
  localStorage.removeItem(RETURN_ROUTE_KEY);
  return decodeReturnRoute(saved, Date.now());
};

/**
 * Read once, as this module loads and before App reads the hash route. supabase-js read the address when its
 * client was created. Error params come off right away; a ?code stays until supabase-js has exchanged it.
 */
const arrival: AuthReturn = (() => {
  if (!supabase || typeof window === 'undefined' || !hasAuthParams(window.location.href)) return { kind: 'none' };
  const href = window.location.href;
  const result = readAuthReturn(href);
  const route = returnRoute(href, takeReturnRoute());
  window.history.replaceState(window.history.state, '', cleanAuthParams(href, route, { keepCode: result.kind === 'code' }));
  return result;
})();

const accountFrom = (session: Session | null): Account => (session?.user
  ? { status: 'signed-in', userId: session.user.id, email: session.user.email ?? null }
  : { status: 'signed-out' });

const currentRoute = () => (window.location.hash.startsWith('#/') ? window.location.hash : '#/practice');

/**
 * Removes an account's data and this browser's learner settings, then starts fresh, so the next
 * person who uses this browser sees nothing of the last one.
 */
const leaveBrowser = async (userId: string | null) => {
  if (userId) await runAccountGone(userId);
  clearDeviceSettings(localStorage);
  localStorage.removeItem(RETURN_ROUTE_KEY);
  // A full reload, so App reads the cleared settings and nothing from this account stays in memory.
  restartAtPractice();
};

const restartAtPractice = () => {
  window.history.replaceState(null, '', '/#/practice');
  window.location.reload();
};

export const AccountProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [account, setAccount] = useState<Account>(supabase ? { status: 'loading' } : { status: 'unavailable' });
  const [notice, setNotice] = useState<AccountNotice | null>(
    arrival.kind === 'error' ? { message: messageForReturnError(arrival.reason) } : null,
  );
  const [signOutState, setSignOutState] = useState<SignOutState>({ step: 'idle' });
  const signingOutHere = useRef(false);
  const lastUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    const auth = supabase.auth;
    let active = true;
    const { data } = auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT' && !signingOutHere.current) {
        // Signed out somewhere other than this tab: another tab, or Supabase ended the session (for
        // example the account was deleted or signed out everywhere). Clear this browser the same way.
        // Deferred, because Supabase calls must not run inside this callback.
        const userId = lastUserId.current;
        setTimeout(() => { void leaveBrowser(userId); }, 0);
        return;
      }
      lastUserId.current = session?.user.id ?? null;
      setAccount(accountFrom(session));
    });

    if (arrival.kind === 'code') {
      auth.initialize().then(async ({ error }) => {
        const { data: { session } } = await auth.getSession();
        // A code nobody could exchange: the link was already used, or opened in another browser.
        if (active && !session) {
          setNotice({ message: error ? SIGN_IN_MESSAGES.linkExpired : SIGN_IN_MESSAGES.otherBrowser });
        }
        window.history.replaceState(window.history.state, '', cleanAuthParams(window.location.href, currentRoute()));
      });
    }

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async (returnTo?: string) => {
    if (!supabase) return false;
    setNotice(null);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/`, skipBrowserRedirect: true },
    });
    if (error || !data.url) {
      setNotice({ message: SIGN_IN_MESSAGES.other });
      return false;
    }
    // Ask first, so a switched-off Google sign-in shows a plain message instead of a raw error page.
    try {
      const check = await fetch(data.url, { redirect: 'manual' });
      if (check.type !== 'opaqueredirect' && !(check.status >= 300 && check.status < 400)) {
        setNotice({ message: SIGN_IN_MESSAGES.googleUnavailable });
        return false;
      }
    } catch {
      setNotice({ message: SIGN_IN_MESSAGES.offline });
      return false;
    }
    saveReturnRoute(returnTo ?? currentRoute());
    window.location.assign(data.url);
    return true;
  }, []);

  const sendEmailLink = useCallback(async (email: string, returnTo?: string): Promise<SendEmailLinkResult> => {
    if (!supabase) return { ok: false, message: "Email sign-in isn't available right now." };
    setNotice(null);
    saveReturnRoute(returnTo ?? currentRoute());
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/` },
      });
      return error ? { ok: false, message: emailLinkErrorText(error) } : { ok: true };
    } catch (error) {
      return { ok: false, message: emailLinkErrorText(error) };
    }
  }, []);

  const confirmSignOut = useCallback(async () => {
    if (!supabase || account.status !== 'signed-in') return;
    const { userId } = account;
    setSignOutState({ step: 'signing-out' });
    signingOutHere.current = true;
    // Local scope: other browsers and devices stay signed in. The local session goes even if the server is unreachable.
    await supabase.auth.signOut({ scope: 'local' });
    await leaveBrowser(userId);
  }, [account]);

  const signOut = useCallback(async () => {
    if (account.status !== 'signed-in') return;
    setSignOutState({ step: 'checking' });
    const check = await runBeforeSignOut();
    if (signOutLosesData(check)) {
      setSignOutState({ step: 'unsynced', check });
      return;
    }
    await confirmSignOut();
  }, [account, confirmSignOut]);

  const cancelSignOut = useCallback(() => setSignOutState({ step: 'idle' }), []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const value = useMemo<AccountApi>(() => ({
    account,
    signInWithGoogle,
    sendEmailLink,
    signOut,
    confirmSignOut,
    cancelSignOut,
    signOutState,
    notice,
    dismissNotice,
  }), [account, signInWithGoogle, sendEmailLink, signOut, confirmSignOut, cancelSignOut, signOutState, notice, dismissNotice]);

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
};

export const useAccount = () => useContext(AccountContext);
