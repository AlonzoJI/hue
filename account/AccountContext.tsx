import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Account } from './types';

// Owned by the sign-in work. This first version only reports who is signed in.

export interface AccountApi {
  account: Account;
  signInWithGoogle: () => Promise<void>;
  sendEmailLink: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const notBuilt = async () => { throw new Error('Sign-in is not built yet.'); };

const AccountContext = createContext<AccountApi>({
  account: { status: 'unavailable' },
  signInWithGoogle: notBuilt,
  sendEmailLink: notBuilt,
  signOut: notBuilt,
});

export const AccountProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [account, setAccount] = useState<Account>(supabase ? { status: 'loading' } : { status: 'unavailable' });

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setAccount(session?.user
        ? { status: 'signed-in', userId: session.user.id, email: session.user.email ?? null }
        : { status: 'signed-out' });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <AccountContext.Provider value={{ account, signInWithGoogle: notBuilt, sendEmailLink: notBuilt, signOut: notBuilt }}>
      {children}
    </AccountContext.Provider>
  );
};

export const useAccount = () => useContext(AccountContext);
