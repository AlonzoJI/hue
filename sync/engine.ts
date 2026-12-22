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

/** How many sessions have not reached the cloud yet. */
export const waitingCount = async (store: OwnerStore) => {
  const [sessions, states] = await Promise.all([store.sessions.all(), store.states.all()]);
  const sent = new Set(states.filter(state => state.sent).map(state => state.id));
  return sessions.filter(rec => canSync(rec) && !sent.has(rec.id)).length;
};

/**
 * Sends everything waiting. Each write is an upsert or an insert that ignores duplicates, so a
 * retry after a failure sends only what is still marked waiting and never makes a second row.
 */
export const push = async (store: OwnerStore, cloud: Cloud, userId: string, textSync: boolean) => {
  const [sessions, stateList] = await Promise.all([store.sessions.all(), store.states.all()]);
  const states = new Map(stateList.map(state => [state.id, state]));
  const stateOf = (id: string): SessionState => states.get(id) ?? { id, sent: false, textSent: false };

  // Sessions.
  const waitingSessions = sessions.filter(rec => canSync(rec) && !stateOf(rec.id).sent);
  for (const part of chunks(waitingSessions)) {
    await cloud.upsertSessions(part.map(rec => sessionRow(rec, userId)));
    const done = part.map(rec => ({ ...stateOf(rec.id), sent: true }));
    await store.states.put(done);
    done.forEach(state => states.set(state.id, state));
  }

  // Words, plus any word a waiting recall points at, so the recall always has its word in the cloud.
  const words = await store.words.all();
  const recalls = (await store.recalls.all()).filter(recall => !recall.sent);
  const neededKeys = new Set(recalls.map(recall => `${recall.language}|${recall.wordKey}`));
  const waitingWords = words.filter(word => !word.sent || neededKeys.has(word.key));
  for (const part of chunks(waitingWords)) {
    await cloud.upsertWords(part.map(word => wordRow(word, userId)));
    await markWordsSent(store, part);
  }

  // Recalls point at words, so they go after them.
  const sendable = recalls.filter(recall => words.some(word => word.key === `${recall.language}|${recall.wordKey}`));
  for (const part of chunks(sendable)) {
    await cloud.insertRecalls(part.map(recall => recallRow(recall, userId)));
    await store.recalls.put(part.map(recall => ({ ...recall, sent: true })));
  }

  // Texts, only with the person's yes, and only for sessions already in the cloud.
  if (textSync) {
    const waitingTexts = sessions.filter(rec => stateOf(rec.id).sent && !stateOf(rec.id).textSent && rec.transcription.trim());
    for (const part of chunks(waitingTexts)) {
      await cloud.upsertTexts(part.map(rec => textRow(rec, userId)));
      await store.states.put(part.map(rec => ({ ...stateOf(rec.id), textSent: true })));
    }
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
  await store.words.put(unchanged.map(word => ({ ...current.get(word.key)!, sent: true })));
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
