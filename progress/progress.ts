import type { Recording, RecordingMetrics } from '../types';
import type { RecallKind } from '../sync/types';
import { recallsFromRecording, wordId, wordKeyOf } from '../sync/mapping';

// Progress over time, from saved sessions and recall history. Plain functions, no React.
//
// Each language is kept separate. Sessions without metrics (recorded before measuring began) are
// skipped, and missing values stay missing: nothing here is guessed or filled in.

export type Measure = 'staying' | 'pace' | 'wordsBack';

/** One recall event, as the device or the account keeps it. */
export interface RecallEvent {
  language: string;
  wordKey: string;
  sessionId: string;
  kind: RecallKind;
  /** ISO time of the session the event came from. */
  at: string;
}

/** One session's place on the journey. */
export interface ProgressPoint {
  session: Recording & { metrics: RecordingMetrics };
  /** ISO time the session was recorded. */
  at: string;
  /** Percent of the words that were in the language, 0 to 100. Null when no words were counted. */
  staying: number | null;
  /** Words in the language a minute. Null when the recording was too short to say. */
  pace: number | null;
  /** Words back by the end of this session. See wordsBackAt. */
  wordsBack: number;
}

const iso = (sessionId: string) => new Date(sessionId).toISOString();

export const hasMetrics = (rec: Recording): rec is Recording & { metrics: RecordingMetrics } => !!rec.metrics;

/** Percent of counted words that were in the language, or null when nothing was counted. */
export const stayingShare = (metrics: Pick<RecordingMetrics, 'targetWords' | 'otherWords'>): number | null => {
  const total = metrics.targetWords + metrics.otherWords;
  return total > 0 ? (metrics.targetWords / total) * 100 : null;
};

/** Languages with at least one session, the most used first, then by name. */
export const languagesOf = (sessions: readonly Recording[]): string[] => {
  const counts = new Map<string, number>();
  for (const rec of sessions) counts.set(rec.targetLanguage, (counts.get(rec.targetLanguage) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([language]) => language);
};

/** Oldest first, by the time each session was recorded. */
export const oldestFirst = <T extends Pick<Recording, 'id'>>(sessions: readonly T[]): T[] =>
  [...sessions].sort((a, b) => Date.parse(a.id) - Date.parse(b.id));

/**
 * Every recall event: the ones saved on the device or in the account, plus the same events worked
 * out from sessions that predate saved events. A session synced without its transcript has no gaps
 * to work from, but its events are already in the saved history. Duplicates count once.
 */
export const recallHistory = (sessions: readonly Recording[], saved: readonly RecallEvent[]): RecallEvent[] => {
  const events = new Map<string, RecallEvent>();
  const keyOf = (event: RecallEvent) => `${event.language}|${event.wordKey}|${event.sessionId}|${event.kind}`;
  for (const event of saved) events.set(keyOf(event), event);
  // In time order, so a word only counts as known once it has been lost before. Saved "lost" events
  // count too: a session synced without its texts has no gaps, but its losses are in the saved history.
  const lostSoFar = new Set<string>();
  const savedLost = saved.filter(event => event.kind === 'lost');
  for (const rec of oldestFirst(sessions)) {
    const sessionTime = Date.parse(rec.id);
    for (const event of savedLost) {
      if (Date.parse(event.at) < sessionTime) lostSoFar.add(wordId(event.language, event.wordKey));
    }
    for (const event of recallsFromRecording(rec, lostSoFar)) {
      const derived: RecallEvent = { language: event.language, wordKey: event.wordKey, sessionId: event.sessionId, kind: event.kind, at: event.at };
      if (!events.has(keyOf(derived))) events.set(keyOf(derived), derived);
    }
    for (const gap of rec.feedback.gaps ?? []) lostSoFar.add(wordId(rec.targetLanguage, wordKeyOf(gap.word)));
  }
  return [...events.values()];
};

/**
 * Words back in one language by a moment: words that got away at some point and were then used in
 * a later session, and have not got away since. A word lost and used in the same session is not back.
 */
export const wordsBackAt = (events: readonly RecallEvent[], language: string, at: string): number => {
  const cutoff = Date.parse(at);
  const byWord = new Map<string, RecallEvent[]>();
  for (const event of events) {
    if (event.language !== language || Date.parse(event.at) > cutoff) continue;
    const list = byWord.get(event.wordKey) ?? [];
    list.push(event);
    byWord.set(event.wordKey, list);
  }
  let back = 0;
  for (const list of byWord.values()) {
    const lostTimes = list.filter(event => event.kind === 'lost').map(event => Date.parse(event.at));
    if (lostTimes.length === 0) continue;
    const lastLost = Math.max(...lostTimes);
    if (list.some(event => event.kind === 'used' && Date.parse(event.at) > lastLost)) back += 1;
  }
  return back;
};

/** The journey in one language, oldest first. Sessions without metrics are left out. */
export const progressPoints = (
  sessions: readonly Recording[], saved: readonly RecallEvent[], language: string,
): ProgressPoint[] => {
  const inLanguage = sessions.filter(rec => rec.targetLanguage === language);
  const events = recallHistory(inLanguage, saved.filter(event => event.language === language));
  return oldestFirst(inLanguage.filter(hasMetrics)).map(session => {
    const at = iso(session.id);
    return {
      session,
      at,
      staying: stayingShare(session.metrics),
      pace: session.metrics.targetWordsPerMinute,
      wordsBack: wordsBackAt(events, language, at),
    };
  });
};

/** The value of one measure at a point, or null when that session can't say. */
export const valueOf = (point: ProgressPoint, measure: Measure): number | null =>
  measure === 'staying' ? point.staying : measure === 'pace' ? point.pace : point.wordsBack;

/** Points recorded between two moments, both included. Either end can be left open. */
export const withinRange = (points: readonly ProgressPoint[], from?: string, to?: string): ProgressPoint[] =>
  points.filter(point => (!from || point.at >= from) && (!to || point.at <= to));
