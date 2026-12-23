import type { Recording } from '../types';
import type { Owner } from '../account/types';
import { NOTHING_TO_LOSE, onAccountGone, onBeforeSignOut, onTextSyncChanged } from '../account/lifecycle';
import { getTextSync } from '../account/textSync';
import { supabase } from '../lib/supabase';
import { deleteAccountDb, onDatabaseBlocked, ownerStore } from '../services/db';
import { supabaseCloud } from '../sync/cloud';
import { clearLocally, clearPendingSince, heldBackCount, saveLocally, textsOnlyHereCount, waitingCount } from '../sync/engine';
import { createRunner } from '../sync/runner';
import type { OwnerStore } from '../sync/types';
import type { RecallEvent } from '../progress/progress';
import { normalizeStage } from '../utils/learner';
import { newestFirst } from '../utils/sessions';

// The sessions of whoever is using Hue in this browser, shared by useSessions and SyncNotices.
// Everything is saved on the device first. Signed in, a copy goes to the account in the background.

export interface SessionsState {
  /** Whose sessions these are. Undefined while the account is loading. */
  owner: Owner | undefined;
  ready: boolean;
  /** Newest first. */
  sessions: Recording[];
  /** Every recall event the device holds for this owner, for the journey. */
  recalls: RecallEvent[];
  /** Sessions not in the cloud yet. Always 0 signed out. */
  waiting: number;
  online: boolean;
  /** A clear of the history that has not reached the account yet. */
  clearPending: boolean;
  /** The last sync did not go through. It retries on its own. */
  syncFailed: boolean;
  /** Sessions saved in this browser while signed out, offered to the account once. 0 when not offered. */
  signedOutOffer: number;
  /** Rows the database refused. They stay on this device only. */
  heldBack: number;
  /** Failed syncs in a row. */
  failedInARow: number;
  /** Another tab running an older Hue keeps the device store from opening. */
  blocked: boolean;
}

const INITIAL: SessionsState = {
  owner: undefined, ready: false, sessions: [], recalls: [], waiting: 0,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  clearPending: false, syncFailed: false, signedOutOffer: 0, heldBack: 0, failedInARow: 0, blocked: false,
};

let state = INITIAL;
const listeners = new Set<() => void>();
const setState = (patch: Partial<SessionsState>) => {
  state = { ...state, ...patch };
  listeners.forEach(listener => listener());
};

export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getState = () => state;

/** localStorage keys that belong to one account. All of them go when the account leaves this browser. */
const accountKeyPrefix = (userId: string) => `hue-sync:${userId}:`;
const askedKey = (userId: string) => `${accountKeyPrefix(userId)}signed-out-asked`;

const storage = () => (typeof localStorage === 'undefined' ? null : localStorage);

const runner = createRunner({
  storeFor: userId => ownerStore(userId),
  cloudFor: async userId => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id === userId ? supabaseCloud(supabase, userId) : null;
  },
  textSyncFor: userId => getTextSync(userId),
  onDone: (userId, result) => {
    if (state.owner !== userId) return;
    setState({ syncFailed: !result.ok, failedInARow: result.ok ? 0 : state.failedInARow + 1 });
    void refresh(userId);
  },
});

/** Bumped on every owner change, so a slow load for the previous owner is dropped. */
let generation = 0;

const loadSessions = async (store: OwnerStore) => {
  const recordings = await store.sessions.all();
  // Recordings saved before the relearner stages keep opening, with their old level mapped.
  return newestFirst(recordings.map(rec => ({ ...rec, proficiencyLevel: normalizeStage(rec.proficiencyLevel) })));
};

const loadRecalls = async (store: OwnerStore): Promise<RecallEvent[]> =>
  (await store.recalls.all()).map(({ language, wordKey, sessionId, kind, at }) => ({ language, wordKey, sessionId, kind, at }));

/** Re-reads the owner's sessions and sync status from the device. */
const refresh = async (owner: Owner) => {
  const token = generation;
  const store = ownerStore(owner);
  const [sessions, recalls, waiting, clearSince, heldBack] = await Promise.all([
    loadSessions(store),
    loadRecalls(store),
    owner === null ? 0 : waitingCount(store),
    owner === null ? null : clearPendingSince(store),
    owner === null ? 0 : heldBackCount(store),
  ]);
  if (token !== generation || state.owner !== owner) return;
  setState({ sessions, recalls, waiting, clearPending: !!clearSince, heldBack, ready: true, blocked: false });
};

const signedOutOfferFor = async (userId: string) => {
  if (storage()?.getItem(askedKey(userId))) return 0;
  return (await ownerStore(null).sessions.all()).length;
};

/** Switches to another owner's store. Nothing of the previous owner stays in memory. */
export const setOwner = async (owner: Owner | undefined) => {
  if (owner === state.owner) return;
  generation += 1;
  const token = generation;
  setState({
    owner, ready: false, sessions: [], recalls: [], waiting: 0, clearPending: false, syncFailed: false, signedOutOffer: 0,
    heldBack: 0, failedInARow: 0,
  });
  if (owner === undefined) return;
  try {
    await refresh(owner);
  } finally {
    // Hue still opens if the device store fails; it just shows no sessions.
    if (token === generation) setState({ ready: true });
  }
  if (owner === null || token !== generation) return;
  runner.resume(owner);
  const offer = await signedOutOfferFor(owner);
  if (token === generation) setState({ signedOutOffer: offer });
  void runner.sync(owner);
};

/** Saves on the device first; signed in, then starts sending it. */
export const addSession = async (recording: Recording) => {
  const owner = state.owner;
  if (owner === undefined) throw new Error('Sessions are not ready yet.');
  await saveLocally(ownerStore(owner), [recording]);
  const recalls = await loadRecalls(ownerStore(owner));
  if (state.owner !== owner) return;
  setState({ sessions: newestFirst([recording, ...state.sessions.filter(rec => rec.id !== recording.id)]), recalls });
  if (owner !== null) {
    setState({ waiting: await waitingCount(ownerStore(owner)) });
    void runner.sync(owner);
  }
};

/**
 * Deletes every session for the current owner. Signed in, the account's copy goes too. The device is
 * cleared at once; if the cloud can't be reached, the clear waits and nothing is pulled back until it
 * has gone through, and SyncNotices says so.
 */
export const clearSessions = async () => {
  const owner = state.owner;
  if (owner === undefined) return;
  const store = ownerStore(owner);
  if (owner === null) {
    await Promise.all([store.sessions.clear(), store.states.clear(), store.words.clear(), store.recalls.clear()]);
    setState({ sessions: [], recalls: [] });
    return;
  }
  await clearLocally(store);
  setState({ sessions: [], recalls: [], waiting: 0, clearPending: true });
  void runner.sync(owner);
};

/** "Add them": copies this browser's signed-out sessions into the account, then removes them from the signed-out store. */
export const acceptSignedOutSessions = async () => {
  const owner = state.owner;
  if (typeof owner !== 'string') return;
  const signedOut = ownerStore(null);
  const recordings = await signedOut.sessions.all();
  // Copied as waiting. They leave the signed-out store only once the account store has them.
  await saveLocally(ownerStore(owner), recordings.map(rec => ({ ...rec, proficiencyLevel: normalizeStage(rec.proficiencyLevel) })));
  const ids = recordings.map(rec => rec.id);
  await signedOut.sessions.remove(ids);
  await signedOut.states.remove(ids);
  if ((await signedOut.sessions.all()).length === 0) {
    await Promise.all([signedOut.words.clear(), signedOut.recalls.clear()]);
  }
  storage()?.setItem(askedKey(owner), 'added');
  if (state.owner !== owner) return;
  setState({ signedOutOffer: 0 });
  await refresh(owner);
  void runner.sync(owner);
};

/** "Keep them separate": leaves them in this browser and does not ask this account again. */
export const declineSignedOutSessions = () => {
  const owner = state.owner;
  if (typeof owner !== 'string') return;
  storage()?.setItem(askedKey(owner), 'kept');
  setState({ signedOutOffer: 0 });
};

/** Syncs the current account now. Resolves true when everything went through. */
export const syncNow = () => (typeof state.owner === 'string' ? runner.sync(state.owner) : Promise.resolve(false));

/** For tests and the lifecycle hooks below. */
export const sessionRunner = runner;

// Lifecycle hooks, registered once when this module loads (App imports it through useSessions).

onBeforeSignOut(async () => {
  const owner = state.owner;
  if (typeof owner !== 'string') return NOTHING_TO_LOSE;
  await runner.sync(owner);
  const store = ownerStore(owner);
  const [unsynced, clearSince, textsOnlyHere] = await Promise.all([
    waitingCount(store), clearPendingSince(store), textsOnlyHereCount(store),
  ]);
  return { unsynced, clearPending: !!clearSince, textsOnlyHere };
});

onDatabaseBlocked(() => setState({ blocked: true }));

onAccountGone(async userId => {
  await runner.stop(userId);
  if (state.owner === userId) {
    generation += 1;
    setState({ ...INITIAL, online: state.online, owner: undefined });
  }
  const keys = storage();
  if (keys) {
    const prefix = accountKeyPrefix(userId);
    Object.keys(keys).filter(key => key.startsWith(prefix)).forEach(key => keys.removeItem(key));
  }
  await deleteAccountDb(userId);
});

onTextSyncChanged((userId, on) => {
  void (async () => {
    const store = ownerStore(userId);
    // Turning it off wipes the account's texts, so every session's text counts as not sent again.
    const states = await store.states.all();
    await store.states.put(states.map(entry => ({ ...entry, textSent: false })));
    if (on && state.owner === userId) await runner.sync(userId);
  })();
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { setState({ online: true }); void syncNow(); });
  window.addEventListener('offline', () => setState({ online: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
}
