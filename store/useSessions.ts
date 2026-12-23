import { useEffect, useSyncExternalStore } from 'react';
import type { Recording } from '../types';
import type { RecallEvent } from '../progress/progress';
import type { Account } from '../account/types';
import { ownerOf } from '../account/types';
import { addSession, clearSessions, getState, setOwner, subscribe } from './sessionStore';

// Each owner has its own store on the device: this browser signed out, or one per account.
// Signed in, sessions also sync with the account in the background (see sync/).

export interface SessionsApi {
  /** False until the sessions for the current owner have loaded. */
  ready: boolean;
  /** Newest first. */
  sessions: Recording[];
  /** Every recall event for the current owner, for the journey. */
  recalls: RecallEvent[];
  /** Saves on the device first. */
  addSession: (recording: Recording) => Promise<void>;
  /** Deletes every session for the current owner. */
  clearSessions: () => Promise<void>;
  /** Another tab running an older Hue keeps sessions from opening. */
  blocked: boolean;
}

export const useSessions = (account: Account): SessionsApi => {
  const owner = ownerOf(account);
  const state = useSyncExternalStore(subscribe, getState);

  // Undefined while the account loads: wait, and read nothing.
  useEffect(() => { void setOwner(owner); }, [owner]);

  // Until the store has switched, show nothing rather than the previous owner's sessions.
  const current = state.owner === owner;
  return {
    ready: current && state.ready,
    sessions: current ? state.sessions : [],
    recalls: current ? state.recalls : [],
    addSession,
    clearSessions,
    blocked: state.blocked,
  };
};
