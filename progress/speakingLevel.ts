import type { Recording, RecordingMetrics } from '../types';
import {
  CONFIRMATIONS, MIN_SESSIONS, SPEAKING_LEVELS, WINDOW, cutoffsFor,
  type Cutoffs, type LevelCutoff, type RankedLevel, type SpeakingLevel,
} from './cutoffs';
import { hasMetrics, oldestFirst, stayingShare } from './progress';

// An estimate of how someone speaks right now, in one language. Separate from the stage they chose,
// and never from the skill scores, because those are judged against that stage. It uses only what
// was measured: how much stayed in the language, how many words in it, and how fast.

type Measured = Recording & { metrics: RecordingMetrics };

/** The three numbers a level is judged on. */
export interface LevelMeasures {
  /** Percent of words in the language. */
  staying: number;
  /** Words in the language in one answer. */
  words: number;
  /** Words in the language a minute. */
  pace: number;
}

export type LevelMeasure = keyof LevelMeasures;

/** One measure that is still below the next level. */
export interface Shortfall {
  measure: LevelMeasure;
  /** The median now. */
  have: number;
  /** The cutoff for the next level. */
  need: number;
}

export type LevelEstimate =
  | {
    status: 'too-few';
    language: string;
    /** Sessions that count so far. */
    counted: number;
    /** Sessions still needed before there is a level. */
    remaining: number;
  }
  | {
    status: 'estimated';
    language: string;
    level: SpeakingLevel;
    /** The sessions behind the level, oldest first. At most WINDOW. */
    basis: Measured[];
    /** Medians of the basis. */
    medians: LevelMeasures;
    /** What the latest sessions alone point to. Differs from level until enough sessions in a row agree. */
    pointsTo: SpeakingLevel;
    /** The next level up and what is short of it. Null at Back. */
    next: { level: RankedLevel; cutoff: LevelCutoff; short: Shortfall[] } | null;
    /** Sessions that count, in all. */
    counted: number;
  };

const rank = (level: SpeakingLevel) => SPEAKING_LEVELS.indexOf(level);

/** On-topic sessions in one language with every measure present, oldest first. Nothing is guessed. */
export const countedSessions = (sessions: readonly Recording[], language: string): Measured[] =>
  oldestFirst(sessions.filter(hasMetrics).filter(rec =>
    rec.targetLanguage === language
    && rec.metrics.onTopic
    && rec.metrics.targetWordsPerMinute !== null
    && stayingShare(rec.metrics) !== null));

export const measuresOf = (rec: Measured): LevelMeasures => ({
  staying: stayingShare(rec.metrics)!,
  words: rec.metrics.targetWords,
  pace: rec.metrics.targetWordsPerMinute!,
});

export const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const mediansOf = (sessions: readonly Measured[]): LevelMeasures => {
  const all = sessions.map(measuresOf);
  return {
    staying: median(all.map(m => m.staying)),
    words: median(all.map(m => m.words)),
    pace: median(all.map(m => m.pace)),
  };
};

const meets = (medians: LevelMeasures, cutoff: LevelCutoff) =>
  medians.staying >= cutoff.staying && medians.words >= cutoff.words && medians.pace >= cutoff.pace;

/** The highest level whose every cutoff the medians meet. Below Understanding is Fragments. */
export const levelFor = (medians: LevelMeasures, cutoffs: Cutoffs): SpeakingLevel => {
  for (const level of ['Back', 'Rusty', 'Understanding'] as const) if (meets(medians, cutoffs[level])) return level;
  return 'Fragments';
};

/** What is short of a level, measure by measure. Empty when the medians meet it. */
export const shortOf = (medians: LevelMeasures, cutoff: LevelCutoff): Shortfall[] =>
  (['staying', 'words', 'pace'] as const)
    .filter(measure => medians[measure] < cutoff[measure])
    .map(measure => ({ measure, have: medians[measure], need: cutoff[measure] }));

/**
 * Moves the level only when the last CONFIRMATIONS sessions all point the same way from it. Then it
 * moves to the nearest level they agree on, so one strong session can't jump two levels at once.
 */
const confirmed = (current: SpeakingLevel, recent: readonly SpeakingLevel[]): SpeakingLevel => {
  if (recent.length < CONFIRMATIONS) return current;
  const last = recent.slice(-CONFIRMATIONS).map(rank);
  const now = rank(current);
  if (last.every(r => r > now)) return SPEAKING_LEVELS[Math.min(...last)];
  if (last.every(r => r < now)) return SPEAKING_LEVELS[Math.max(...last)];
  return current;
};

/** The speaking level in one language, worked out session by session from the start. */
export const speakingLevel = (sessions: readonly Recording[], language: string): LevelEstimate => {
  const counted = countedSessions(sessions, language);
  if (counted.length < MIN_SESSIONS) {
    return { status: 'too-few', language, counted: counted.length, remaining: MIN_SESSIONS - counted.length };
  }
  const cutoffs = cutoffsFor(language);
  const pointed: SpeakingLevel[] = [];
  let level: SpeakingLevel | null = null;
  for (let end = MIN_SESSIONS; end <= counted.length; end += 1) {
    const window = counted.slice(Math.max(0, end - WINDOW), end);
    const pointsTo = levelFor(mediansOf(window), cutoffs);
    // Only sessions after the first estimate can move it.
    if (level !== null) pointed.push(pointsTo);
    level = level === null ? pointsTo : confirmed(level, pointed);
    if (level !== pointsTo) continue;
    pointed.length = 0;
  }
  const basis = counted.slice(-WINDOW);
  const medians = mediansOf(basis);
  const current = level!;
  const nextLevel = SPEAKING_LEVELS[rank(current) + 1] as RankedLevel | undefined;
  return {
    status: 'estimated',
    language,
    level: current,
    basis,
    medians,
    pointsTo: levelFor(medians, cutoffs),
    next: nextLevel ? { level: nextLevel, cutoff: cutoffs[nextLevel], short: shortOf(medians, cutoffs[nextLevel]) } : null,
    counted: counted.length,
  };
};
