// Where speaking levels start. The one place these numbers live.
//
// Words are counted by Gemini, and languages count words differently (Japanese has no spaces,
// German joins words, Spanish drops pronouns), so every level is an estimate. A language can get
// its own cutoffs later by adding it to BY_LANGUAGE.

export const SPEAKING_LEVELS = ['Fragments', 'Understanding', 'Rusty', 'Back'] as const;
export type SpeakingLevel = typeof SPEAKING_LEVELS[number];

/** A level above Fragments. Fragments is anything below Understanding. */
export type RankedLevel = Exclude<SpeakingLevel, 'Fragments'>;

export interface LevelCutoff {
  /** Percent of words in the language. */
  staying: number;
  /** Words in the language in one answer. */
  words: number;
  /** Words in the language a minute. */
  pace: number;
}

export type Cutoffs = Record<RankedLevel, LevelCutoff>;

export const DEFAULT_CUTOFFS: Cutoffs = {
  Understanding: { staying: 60, words: 25, pace: 25 },
  Rusty: { staying: 80, words: 60, pace: 50 },
  Back: { staying: 95, words: 100, pace: 90 },
};

/** Per-language cutoffs, keyed by the language name Hue saves, such as "Japanese". None yet. */
const BY_LANGUAGE: Partial<Record<string, Cutoffs>> = {};

export const cutoffsFor = (language: string): Cutoffs => BY_LANGUAGE[language] ?? DEFAULT_CUTOFFS;

/** No level before this many sessions. */
export const MIN_SESSIONS = 3;
/** The level looks at this many of the latest sessions. */
export const WINDOW = 5;
/** The level changes only after this many sessions in a row support the change. */
export const CONFIRMATIONS = 2;
