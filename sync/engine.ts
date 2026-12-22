import type { Recording } from '../types';
import {
  canSync, mergeNewWords, recallRow, recallsFromRecording, sessionRow, textRow, wordRow, wordsFromRecording,
} from './mapping';
import { planMerge } from './merge';
import type { Cloud, LocalWord, OwnerStore, SessionState } from './types';

// The sync steps, free of the browser: they take a store and a cloud, so tests can pass in-memory ones.

const CHUNK = 500;
/** Set while a "clear history" still has to reach the cloud. Its value is the time of the clear. */
export const CLEAR_PENDING = 'clear-pending';

const chunks = <T>(items: T[]) => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
};

const byKey = <T extends { key: string }>(items: T[]) => new Map(items.map(item => [item.key, item]));

/** The database refused the row itself (bad data or a broken rule), as opposed to a dropped connection. */
const isRowProblem = (error: unknown) =>
  /^(22|23)/.test(String((error as { code?: unknown } | null)?.code ?? ''));

/**
 * Sends items in chunks. If the database refuses a chunk because of a bad row, the chunk goes again
 * row by row and the bad rows are set aside, so one row can never hold up everything else.
 * Connection problems still throw, so the whole sync is retried later.
 */
const sendAll = async <T>(
  items: T[],
  send: (part: T[]) => Promise<void>,
  sent: (part: T[]) => Promise<void>,
  refused: (part: T[]) => Promise<void>,
) => {
  for (const part of chunks(items)) {
    try {
      await send(part);
      await sent(part);
      continue;
    } catch (error) {
      if (!isRowProblem(error)) throw error;
    }
    for (const item of part) {
      try {
        await send([item]);
        await sent([item]);
      } catch (error) {
        if (!isRowProblem(error)) throw error;
        await refused([item]);
      }
    }
  }
};

/**
 * Saves a session on the device with its words and recall events, all marked as waiting.
 * Signed out, nothing here is ever sent: only an account's store is pushed.
 */
export const saveLocally = async (store: OwnerStore, recordings: Recording[], now = new Date().toISOString()) => {
  if (recordings.length === 0) return;
  const known = byKey(await store.words.all());
  const changedWords = mergeNewWords(known, recordings.flatMap(rec => wordsFromRecording(rec, now)));
  const knownKeys = new Set([...known.keys(), ...changedWords.map(word => word.key)]);
  const existingRecalls = new Set((await store.recalls.all()).map(recall => recall.key));
  const recalls = recordings
    .flatMap(rec => recallsFromRecording(rec, knownKeys))
    .filter(recall => !existingRecalls.has(recall.key));
  const existingStates = new Map((await store.states.all()).map(state => [state.id, state]));
  // The session itself goes first: it is what the person cares about if anything later fails.
  await store.sessions.put(recordings);
  await store.states.put(recordings.map(rec => existingStates.get(rec.id) ?? { id: rec.id, sent: false, textSent: false }));
  await store.words.put(changedWords);
  await store.recalls.put(recalls);
};

/**
 * How many sessions have not fully reached the cloud: the session itself, or one of its word
 * events. Rows the database refused are counted by heldBackCount instead.
 */
export const waitingCount = async (store: OwnerStore) => {
  const [sessions, stateList, recalls] = await Promise.all([store.sessions.all(), store.states.all(), store.recalls.all()]);
  const states = new Map(stateList.map(state => [state.id, state]));
  const ids = new Set(sessions.map(rec => rec.id));
  const waiting = new Set<string>();
  for (const rec of sessions) {
    const state = states.get(rec.id);
    if (canSync(rec) && !state?.sent && !state?.rejected) waiting.add(rec.id);
  }
  for (const recall of recalls) {
    if (!recall.sent && !recall.rejected && ids.has(recall.sessionId)) waiting.add(recall.sessionId);
  }
  return waiting.size;
};

/** Sessions, words, events and texts the database refused. They stay on this device only. */
export const heldBackCount = async (store: OwnerStore) => {
  const [states, words, recalls] = await Promise.all([store.states.all(), store.words.all(), store.recalls.all()]);
  return states.filter(state => state.rejected || state.textRejected).length
    + words.filter(word => word.rejected).length
    + recalls.filter(recall => recall.rejected).length;
};

/** Sessions whose transcript and written feedback exist only on this device. */
export const textsOnlyHereCount = async (store: OwnerStore) => {
  const [sessions, stateList] = await Promise.all([store.sessions.all(), store.states.all()]);
  const states = new Map(stateList.map(state => [state.id, state]));
  return sessions.filter(rec => rec.transcription.trim() && !states.get(rec.id)?.textSent).length;
};

/**
 * Sends everything waiting. Each write is an upsert or an insert that ignores duplicates, so a
 * retry after a failure sends only what is still marked waiting and never makes a second row.
 */
export const push = async (store: OwnerStore, cloud: Cloud, userId: string, textSync: boolean) => {
  const [sessions, stateList] = await Promise.all([store.sessions.all(), store.states.all()]);
  const states = new Map(stateList.map(state => [state.id, state]));
  const stateOf = (id: string): SessionState => states.get(id) ?? { id, sent: false, textSent: false };

  const putStates = async (next: SessionState[]) => {
    await store.states.put(next);
    next.forEach(state => states.set(state.id, state));
  };

  // Sessions.
  const waitingSessions = sessions.filter(rec => canSync(rec) && !stateOf(rec.id).sent && !stateOf(rec.id).rejected);
  await sendAll(
    waitingSessions,
    part => cloud.upsertSessions(part.map(rec => sessionRow(rec, userId))),
    part => putStates(part.map(rec => ({ ...stateOf(rec.id), sent: true }))),
    part => putStates(part.map(rec => ({ ...stateOf(rec.id), rejected: true }))),
  );

  // Words, plus any word a waiting recall points at, so the recall always has its word in the cloud.
  const words = (await store.words.all()).filter(word => !word.rejected);
  const recalls = (await store.recalls.all()).filter(recall => !recall.sent && !recall.rejected);
  const neededKeys = new Set(recalls.map(recall => `${recall.language}|${recall.wordKey}`));
  const waitingWords = words.filter(word => !word.sent || neededKeys.has(word.key));
  const refusedWords = new Set<string>();
  await sendAll(
    waitingWords,
    part => cloud.upsertWords(part.map(word => wordRow(word, userId))),
    part => markWordsSent(store, part),
    async part => {
      part.forEach(word => refusedWords.add(word.key));
      await store.words.put(part.map(word => ({ ...word, rejected: true })));
    },
  );

  // Recalls point at words, so they go after them.
  const wordKeys = new Set(words.filter(word => !refusedWords.has(word.key)).map(word => word.key));
  const sendable = recalls.filter(recall => wordKeys.has(`${recall.language}|${recall.wordKey}`));
  await sendAll(
    sendable,
    part => cloud.insertRecalls(part.map(recall => recallRow(recall, userId))),
    part => store.recalls.put(part.map(recall => ({ ...recall, sent: true }))),
    part => store.recalls.put(part.map(recall => ({ ...recall, rejected: true }))),
  );

  // Texts, only with the person's yes, and only for sessions already in the cloud.
  if (textSync) {
    const waitingTexts = sessions.filter(rec => {
      const state = stateOf(rec.id);
      return state.sent && !state.textSent && !state.textRejected && rec.transcription.trim();
    });
    await sendAll(
      waitingTexts,
      part => cloud.upsertTexts(part.map(rec => textRow(rec, userId))),
      part => putStates(part.map(rec => ({ ...stateOf(rec.id), textSent: true }))),
      part => putStates(part.map(rec => ({ ...stateOf(rec.id), textRejected: true }))),
    );
  }
};

/** Marks words sent, unless they changed on this device while they were on the way. */
const markWordsSent = async (store: OwnerStore, sentWords: LocalWord[]) => {
  const current = byKey(await store.words.all());
  const unchanged = sentWords.filter(word => {
    const now = current.get(word.key);
    return now && now.word === word.word && now.meaning === word.meaning
      && now.updatedAt === word.updatedAt && now.firstLostAt === word.firstLostAt;
  });
  await store.words.put(unchanged.map(word => ({ ...current.get(word.key)!, sent: true, rejected: false })));
};

/** Reads the whole account and merges it in. Nothing is removed unless the pull arrived in full. */
export const pull = async (store: OwnerStore, cloud: Cloud) => {
  const snapshot = await cloud.pullAll();
  const [sessions, states, words, recalls] = await Promise.all([
    store.sessions.all(), store.states.all(), store.words.all(), store.recalls.all(),
  ]);
  const plan = planMerge({ sessions, states, words, recalls }, snapshot);
  await store.sessions.put(plan.addSessions);
  await store.sessions.remove(plan.removeSessionIds);
  await store.states.remove(plan.removeSessionIds);
  await store.states.put(plan.putStates);
  await store.words.put(plan.putWords);
  await store.words.remove(plan.removeWordKeys);
  await store.recalls.put(plan.putRecalls);
  await store.recalls.remove(plan.removeRecallKeys);
  return plan;
};

/** Clears everything for this owner on the device, and marks the clear as owed to the cloud. */
export const clearLocally = async (store: OwnerStore, now = new Date().toISOString()) => {
  // The cutoff covers everything this device holds, even if its clock is behind a session's time.
  const [sessions, words, recalls] = await Promise.all([store.sessions.all(), store.words.all(), store.recalls.all()]);
  const times = [
    now,
    ...sessions.filter(canSync).map(rec => new Date(rec.id).toISOString()),
    ...words.map(word => word.updatedAt),
    ...recalls.map(recall => recall.at),
  ];
  const cutoff = times.reduce((latest, time) => (time > latest ? time : latest));
  const pending = await clearPendingSince(store);
  await store.meta.put([{ key: CLEAR_PENDING, value: pending && pending > cutoff ? pending : cutoff }]);
  await Promise.all([store.sessions.clear(), store.states.clear(), store.words.clear(), store.recalls.clear()]);
};

export const clearPendingSince = async (store: OwnerStore) =>
  (await store.meta.all()).find(entry => entry.key === CLEAR_PENDING)?.value ?? null;

/**
 * One full sync: a clear that is still owed goes first, then everything waiting goes up, then the
 * account comes down and is merged. If the clear cannot reach the cloud, nothing is pulled, so the
 * cleared sessions do not come back.
 */
export const syncOnce = async (store: OwnerStore, cloud: Cloud, userId: string, textSync: boolean) => {
  const clearSince = await clearPendingSince(store);
  if (clearSince) {
    await cloud.deleteUpTo(clearSince);
    await store.meta.remove([CLEAR_PENDING]);
  }
  await push(store, cloud, userId, textSync);
  return pull(store, cloud);
};
