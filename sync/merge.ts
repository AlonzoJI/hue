import type { Recording } from '../types';
import { recallId, recordingFromCloud, wordId } from './mapping';
import type { CloudSnapshot, LocalRecall, LocalWord, SessionState } from './types';

/** What this device holds for one account, as merge sees it. */
export interface LocalSnapshot {
  sessions: Recording[];
  states: SessionState[];
  words: LocalWord[];
  recalls: LocalRecall[];
}

/** The changes that bring the device in line with a complete pull. */
export interface MergePlan {
  addSessions: Recording[];
  /** Synced before and missing from the cloud now: deleted on another device. */
  removeSessionIds: string[];
  putStates: SessionState[];
  putWords: LocalWord[];
  removeWordKeys: string[];
  putRecalls: LocalRecall[];
  removeRecallKeys: string[];
}

const iso = (value: string) => new Date(value).toISOString();
const earlier = (a: string, b: string) => (iso(a) <= iso(b) ? a : b);

/**
 * Merges a complete pull into the device. Call only when every page of the pull arrived: anything
 * already synced that the cloud no longer has is treated as deleted elsewhere.
 *
 * - A cloud session not on this device is rebuilt from its row (without texts unless synced).
 * - A local session never synced stays and is uploaded on the next push.
 * - Words: the newer updated_at wins for word and meaning; the earliest first-lost time is kept.
 * - Recalls: the union of both sides.
 */
export const planMerge = (local: LocalSnapshot, cloud: CloudSnapshot): MergePlan => {
  const states = new Map(local.states.map(state => [state.id, state]));
  const localSessions = new Map(local.sessions.map(rec => [rec.id, rec]));
  const cloudSessions = new Map(cloud.sessions.map(row => [row.client_id, row]));
  const texts = new Map(cloud.texts.map(text => [text.client_id, text]));

  // Words first, so rebuilt sessions show the winning meanings.
  const localWords = new Map(local.words.map(word => [word.key, word]));
  const cloudWordKeys = new Set<string>();
  const putWords: LocalWord[] = [];
  const merged = new Map<string, { word: string; meaning: string }>();
  for (const row of cloud.words) {
    const key = wordId(row.language, row.word_key);
    cloudWordKeys.add(key);
    const mine = localWords.get(key);
    const theirs: LocalWord = {
      key, language: row.language, wordKey: row.word_key, word: row.word, meaning: row.meaning,
      firstLostAt: iso(row.first_lost_at), updatedAt: iso(row.updated_at), sent: true,
    };
    let result: LocalWord;
    if (!mine) result = theirs;
    else if (!mine.sent && iso(mine.updatedAt) > theirs.updatedAt) {
      // A newer change here that has not gone up yet. It stays waiting.
      result = { ...mine, firstLostAt: earlier(mine.firstLostAt, theirs.firstLostAt) };
    } else if (iso(mine.updatedAt) > theirs.updatedAt) {
      // Sent, yet the cloud is older: it lost the race to an older device change. Send again.
      result = { ...mine, firstLostAt: earlier(mine.firstLostAt, theirs.firstLostAt), sent: false };
    } else {
      const firstLostAt = earlier(mine.firstLostAt, theirs.firstLostAt);
      result = { ...theirs, firstLostAt, sent: iso(firstLostAt) === theirs.firstLostAt };
    }
    merged.set(key, result);
    const unchanged = mine && mine.word === result.word && mine.meaning === result.meaning
      && mine.updatedAt === result.updatedAt && mine.firstLostAt === result.firstLostAt && mine.sent === result.sent;
    if (!unchanged) putWords.push(result);
  }
  const removeWordKeys: string[] = [];
  for (const word of local.words) {
    if (cloudWordKeys.has(word.key)) continue;
    if (word.sent) removeWordKeys.push(word.key);
    else merged.set(word.key, word);
  }

  // Recalls: union. Sent ones the cloud no longer has were deleted elsewhere.
  const cloudRecallKeys = new Set<string>();
  const localRecalls = new Map(local.recalls.map(recall => [recall.key, recall]));
  const putRecalls: LocalRecall[] = [];
  for (const row of cloud.recalls) {
    const key = recallId(row.language, row.word_key, row.session_client_id, row.kind);
    cloudRecallKeys.add(key);
    const mine = localRecalls.get(key);
    if (mine?.sent) continue;
    putRecalls.push({
      key, language: row.language, wordKey: row.word_key, sessionId: row.session_client_id,
      kind: row.kind, at: iso(row.at), sent: true,
    });
  }
  const removeRecallKeys = local.recalls
    .filter(recall => recall.sent && !cloudRecallKeys.has(recall.key))
    .map(recall => recall.key);

  // Sessions.
  const addSessions: Recording[] = [];
  const putStates: SessionState[] = [];
  for (const row of cloud.sessions) {
    const mine = localSessions.get(row.client_id);
    const text = texts.get(row.client_id);
    if (!mine) {
      addSessions.push(recordingFromCloud(row, merged, cloud.recalls, text));
      putStates.push({ id: row.client_id, sent: true, textSent: !!text });
      continue;
    }
    const state = states.get(row.client_id);
    // This device thinks its text is in the cloud, but the cloud has none: text sync was turned off
    // and on again somewhere. Send it again, while text sync is on.
    const textMissing = !!state?.textSent && !text && !!mine.transcription.trim();
    if (!state?.sent || textMissing) {
      putStates.push({ ...state, id: row.client_id, sent: true, textSent: textMissing ? false : state?.textSent ?? false });
    }
    // A session that came without its transcript picks it up once texts are synced.
    if (text && !mine.transcription.trim()) {
      addSessions.push(recordingFromCloud(row, merged, cloud.recalls, text));
      putStates.push({ id: row.client_id, sent: true, textSent: true });
    }
  }
  const removeSessionIds = local.sessions
    .filter(rec => states.get(rec.id)?.sent && !cloudSessions.has(rec.id))
    .map(rec => rec.id);

  return { addSessions, removeSessionIds, putStates, putWords, removeWordKeys, putRecalls, removeRecallKeys };
};
