import type { Recording, SentencePiece } from '../types';

// The shapes sync works with. The device is the source of truth; the cloud holds a copy.

/** Whether a session (and, separately, its texts) has reached the cloud. */
export interface SessionState {
  id: string;
  sent: boolean;
  textSent: boolean;
  /** The database refused this session. It stays on the device and is not sent again. */
  rejected?: boolean;
  /** The database refused this session's texts. */
  textRejected?: boolean;
}

/** A word that got away, as this device knows it. `key` is `${language}|${wordKey}`. */
export interface LocalWord {
  key: string;
  language: string;
  wordKey: string;
  word: string;
  meaning: string;
  firstLostAt: string;
  /** When this device last changed the word or meaning. The newer change wins across devices. */
  updatedAt: string;
  sent: boolean;
  /** The database refused this word. It stays on the device and is not sent again. */
  rejected?: boolean;
}

export type RecallKind = 'lost' | 'used';

/** One recall event. Never edited. `key` joins language, word key, session id and kind. */
export interface LocalRecall {
  key: string;
  language: string;
  wordKey: string;
  sessionId: string;
  kind: RecallKind;
  at: string;
  sent: boolean;
  /** The database refused this event. It stays on the device and is not sent again. */
  rejected?: boolean;
}

export interface MetaEntry {
  key: string;
  value: string;
}

/** One kind of record in a local store. */
export interface Table<T> {
  all: () => Promise<T[]>;
  put: (items: T[]) => Promise<void>;
  remove: (keys: string[]) => Promise<void>;
  clear: () => Promise<void>;
}

/** Everything one owner (an account, or this browser signed out) keeps on the device. */
export interface OwnerStore {
  sessions: Table<Recording>;
  states: Table<SessionState>;
  words: Table<LocalWord>;
  recalls: Table<LocalRecall>;
  meta: Table<MetaEntry>;
}

// Rows as the cloud stores them (see supabase/migrations).

export interface SessionRow {
  user_id: string;
  client_id: string;
  recorded_at: string;
  language: string;
  stage: string;
  topic_id: string | null;
  prompt_en: string | null;
  overall_score: number;
  grammar_score: number;
  pronunciation_score: number;
  fluency_score: number;
  vocabulary_score: number;
  clarity_score: number;
  target_share: number | null;
  duration_seconds: number | null;
  target_words: number | null;
  other_words: number | null;
  target_wpm: number | null;
  on_topic: boolean | null;
  scoring_version: number | null;
  challenge_words: { word: string; used: boolean }[];
  strip_lengths: number[];
  strip_lost: boolean[];
}

export interface WordRow {
  user_id: string;
  language: string;
  word_key: string;
  word: string;
  meaning: string;
  first_lost_at: string;
  updated_at: string;
}

export interface RecallRow {
  user_id: string;
  language: string;
  word_key: string;
  session_client_id: string;
  kind: RecallKind;
  at: string;
}

/** What only the device keeps, unless the person turns on transcript sync. */
export interface TextDetails {
  skills: Record<'grammar' | 'pronunciation' | 'fluency' | 'vocabulary' | 'clarity', string>;
  kept: { quote: string; note: string }[];
  /** `pieces` only on sessions scored after sentences could be tapped, and only when they joined back into `example`. */
  gaps: { word: string; said: string; example: string; pieces?: SentencePiece[] }[];
  practice: { word: string; feedback: string }[];
}

export interface TextRow {
  user_id: string;
  client_id: string;
  transcription: string;
  details: TextDetails;
}

/** Everything the cloud holds for one account, read in full. */
export interface CloudSnapshot {
  sessions: SessionRow[];
  words: WordRow[];
  recalls: RecallRow[];
  texts: TextRow[];
}

/** The cloud, as sync uses it. Every write is safe to repeat. */
export interface Cloud {
  upsertSessions: (rows: SessionRow[]) => Promise<void>;
  upsertWords: (rows: WordRow[]) => Promise<void>;
  /** Insert, ignoring events that are already there. */
  insertRecalls: (rows: RecallRow[]) => Promise<void>;
  upsertTexts: (rows: TextRow[]) => Promise<void>;
  /** Reads every row. Throws unless every page arrived. */
  pullAll: () => Promise<CloudSnapshot>;
  /**
   * Deletes sessions and recalls up to a time, and words nothing later needs. Texts go with their
   * sessions. Refused unless the signed-in person is this account.
   */
  deleteUpTo: (cutoff: string) => Promise<void>;
}
