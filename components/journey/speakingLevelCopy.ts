import type { Recording } from '../../types';
import {
  CONFIRMATIONS, MIN_SESSIONS, SPEAKING_LEVELS, WINDOW, cutoffsFor,
  type LevelCutoff, type SpeakingLevel,
} from '../../progress/cutoffs';
import { hasMetrics, stayingShare } from '../../progress/progress';
import { measuresOf, speakingLevel, type LevelEstimate, type LevelMeasure, type LevelMeasures, type Shortfall } from '../../progress/speakingLevel';
import { dayLabel, sessionTitle } from '../../utils/sessions';

// Every sentence in the speaking level section, worked out from progress/speakingLevel and
// progress/cutoffs, so the numbers in the words are always the real ones. No React here.

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** "one", "two" ... "nine", then digits. */
export const numberWord = (count: number) => NUMBER_WORDS[count] ?? String(count);

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "one session", "three sessions". */
const sessionsWord = (count: number) => `${numberWord(count)} ${count === 1 ? 'session' : 'sessions'}`;

/** Joins "a", "a and b", "a, b and c". */
const joinAnd = (parts: readonly string[]) =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

/**
 * A median as it is shown next to the cutoff it is short of. Rounded, unless rounding would make it
 * look as if it already meets the cutoff; then one decimal, so "now 80%" never sits under "at least 80%".
 */
export const shownValue = (have: number, need?: number) => {
  const rounded = Math.round(have);
  if (need !== undefined && have < need && rounded >= need) return (Math.floor(have * 10) / 10).toFixed(1);
  return String(rounded);
};

/** One measure in plain words, such as "at least 80% of your words in Spanish". */
const needText = (measure: LevelMeasure, need: number, language: string) => {
  switch (measure) {
    case 'staying': return `at least ${need}% of your words in ${language}`;
    case 'words': return `at least ${need} ${language} words in an answer`;
    case 'pace': return `at least ${need} ${language} words a minute`;
  }
};

const unit = (measure: LevelMeasure) => (measure === 'staying' ? '%' : '');

/** "at least 80% of your words in Spanish (now 72%)" */
export const shortfallText = (short: Shortfall, language: string) =>
  `${needText(short.measure, short.need, language)} (now ${shownValue(short.have, short.need)}${unit(short.measure)})`;

/** The three numbers of one session, in plain words. */
export const measuresText = (measures: LevelMeasures, language: string) =>
  `${Math.round(measures.staying)}% in ${language}, ${Math.round(measures.words)} ${language} words, `
  + `${Math.round(measures.pace)} words a minute`;

/** One level's cutoffs in plain words, such as "80% in Spanish, 60 words in an answer and 50 words a minute". */
export const cutoffText = (cutoff: LevelCutoff, language: string) =>
  `${cutoff.staying}% in ${language}, ${cutoff.words} words in an answer and ${cutoff.pace} words a minute`;

// ─── Sessions that did not count ──────────────────────────────────────

export interface Uncounted {
  /** Recorded before Hue began measuring, so there is nothing to go on. */
  beforeMeasuring: number;
  /** Measured, but the answer went off the question. */
  offTopic: number;
  /** On the question, but too short to give a pace or a word count. */
  tooShort: number;
}

/** Sessions in one language that the level leaves out, by reason. Mirrors countedSessions in progress/speakingLevel. */
export const uncountedSessions = (recordings: readonly Recording[], language: string): Uncounted => {
  const result: Uncounted = { beforeMeasuring: 0, offTopic: 0, tooShort: 0 };
  for (const rec of recordings) {
    if (rec.targetLanguage !== language) continue;
    if (!hasMetrics(rec)) result.beforeMeasuring += 1;
    else if (!rec.metrics.onTopic) result.offTopic += 1;
    else if (rec.metrics.targetWordsPerMinute === null || stayingShare(rec.metrics) === null) result.tooShort += 1;
  }
  return result;
};

const REASONS: Record<keyof Uncounted, { one: string; all: string; some: (count: number) => string }> = {
  offTopic: {
    one: 'it went off the question',
    all: 'they all went off the question',
    some: count => `${numberWord(count)} went off the question`,
  },
  tooShort: {
    one: 'it was too short to measure',
    all: 'they were all too short to measure',
    some: count => `${numberWord(count)} ${count === 1 ? 'was' : 'were'} too short to measure`,
  },
  beforeMeasuring: {
    one: 'it was recorded before Hue started measuring speaking',
    all: 'they were all recorded before Hue started measuring speaking',
    some: count => `${numberWord(count)} ${count === 1 ? 'was' : 'were'} recorded before Hue started measuring speaking`,
  },
};

/** "Two of your Spanish sessions don't count: one went off the question and one was too short to measure." */
export const uncountedText = (uncounted: Uncounted, language: string): string | null => {
  const total = uncounted.beforeMeasuring + uncounted.offTopic + uncounted.tooShort;
  if (total === 0) return null;
  const present = (['offTopic', 'tooShort', 'beforeMeasuring'] as const).filter(reason => uncounted[reason] > 0);
  const subject = total === 1
    ? `One of your ${language} sessions doesn't count`
    : `${capitalize(numberWord(total))} of your ${language} sessions don't count`;
  const why = present.length === 1
    ? (total === 1 ? REASONS[present[0]].one : REASONS[present[0]].all)
    : joinAnd(present.map(reason => REASONS[reason].some(uncounted[reason])));
  return `${subject}: ${why}.`;
};

// ─── The bar ──────────────────────────────────────────────────────────

export interface BarSegment {
  level: SpeakingLevel;
  /** How much of this segment is filled, from 0 to 1. */
  fill: number;
  current: boolean;
}

/**
 * How far along the current level is toward the next one. Each measure is placed between the current
 * level's cutoff (zero for Fragments) and the next level's, and the one furthest behind sets the fill,
 * because every cutoff has to be met. Full at Back.
 */
export const progressWithinLevel = (level: SpeakingLevel, medians: LevelMeasures, language: string): number => {
  const cutoffs = cutoffsFor(language);
  const rank = SPEAKING_LEVELS.indexOf(level);
  const next = SPEAKING_LEVELS[rank + 1];
  if (!next || next === 'Fragments') return 1;
  const from: LevelCutoff = level === 'Fragments' ? { staying: 0, words: 0, pace: 0 } : cutoffs[level];
  const to = cutoffs[next];
  const parts = (['staying', 'words', 'pace'] as const).map(measure => {
    const span = to[measure] - from[measure];
    const part = span > 0 ? (medians[measure] - from[measure]) / span : 1;
    return Math.min(1, Math.max(0, part));
  });
  return Math.min(...parts);
};

export const barSegments = (level: SpeakingLevel, fill: number): BarSegment[] => {
  const rank = SPEAKING_LEVELS.indexOf(level);
  return SPEAKING_LEVELS.map((name, i) => ({
    level: name,
    fill: i < rank ? 1 : i === rank ? fill : 0,
    current: i === rank,
  }));
};

/** What a screen reader hears for the bar. */
export const barLabel = (level: SpeakingLevel, fill: number) => {
  const rank = SPEAKING_LEVELS.indexOf(level);
  const done = SPEAKING_LEVELS.slice(0, rank);
  const behind = done.length ? `${joinAnd(done)} ${done.length === 1 ? 'is' : 'are'} behind you. ` : '';
  const next = SPEAKING_LEVELS[rank + 1];
  if (!next) return `Speaking level: ${level}, the last of four. ${behind}`.trim();
  const along = fill >= 1
    ? `Your typical numbers already meet ${next}.`
    : fill <= 0
    ? `You have not started from ${level} toward ${next} yet, going by the measure furthest behind.`
    : `You are about ${Math.round(fill * 100)} percent of the way from ${level} to ${next}, going by the measure furthest behind.`;
  return `Speaking level: ${level}, ${numberWord(rank + 1)} of four. ${behind}${along}`;
};

// ─── The whole section ────────────────────────────────────────────────

export interface BasisRow {
  id: string;
  day: string;
  topic: string;
  numbers: string;
}

export interface SpeakingLevelCopy {
  heading: { main: string; detail: string };
  /** Null before there is a level. */
  bar: { segments: BarSegment[]; label: string } | null;
  /** Why there is no level yet, or what moves it next. */
  lines: string[];
  /** Said when the latest sessions point to a different level than the current one. */
  pending: string | null;
  /** The sessions behind the level, newest first. Empty before there is a level. */
  basis: BasisRow[];
  basisTitle: string | null;
  /** Shown in the open "How Hue works this out" panel. */
  how: string[];
}

const pendingText = (estimate: Extract<LevelEstimate, { status: 'estimated' }>): string | null => {
  const { level, pointsTo } = estimate;
  if (pointsTo === level) return null;
  const up = SPEAKING_LEVELS.indexOf(pointsTo) > SPEAKING_LEVELS.indexOf(level);
  return `With your latest session, your typical numbers point to ${pointsTo}, ${up ? 'above' : 'below'} ${level}. `
    + `Hue changes the level only when ${numberWord(CONFIRMATIONS)} sessions in a row point the same way, so it stays at ${level} for now. `
    + `If your next session still points to ${pointsTo} or ${up ? 'higher' : 'lower'}, the level moves ${up ? 'up' : 'down'}.`;
};

const nextLines = (estimate: Extract<LevelEstimate, { status: 'estimated' }>, language: string): string[] => {
  if (!estimate.next) return [`${estimate.level} is the last level Hue measures, so there is no next one to reach.`];
  // Waiting to confirm a change: the pending line says what happens next.
  if (estimate.pointsTo !== estimate.level) return [];
  const { level, short } = estimate.next;
  const met = (['staying', 'words', 'pace'] as const).filter(m => !short.some(s => s.measure === m));
  const metNames: Record<LevelMeasure, string> = {
    staying: `how much stays in ${language}`,
    words: 'how many words you say',
    pace: 'your pace',
  };
  const lines = [`To reach ${level}, your typical session needs ${joinAnd(short.map(s => shortfallText(s, language)))}.`];
  if (met.length) lines.push(`${capitalize(joinAnd(met.map(m => metNames[m])))} ${met.length === 1 ? 'is' : 'are'} already there.`);
  return lines;
};

export const howItWorks = (language: string, uncounted: string | null): string[] => {
  const cutoffs = cutoffsFor(language);
  return [
    `Hue looks at three numbers from each session: how much of what you said was in ${language}, `
      + `how many ${language} words you said, and how many ${language} words you said a minute.`,
    `For each one it takes the middle value of your last ${WINDOW} sessions that stayed on the question and were measured, `
      + `so one unusual session can't swing it. That middle value is what this page calls your typical session. `
      + `There is no level until you have ${numberWord(MIN_SESSIONS)} of those sessions.`,
    `The level only changes when ${numberWord(CONFIRMATIONS)} sessions in a row point the same way.`,
    `For ${language}, Understanding starts at ${cutoffText(cutoffs.Understanding, language)}. `
      + `Rusty starts at ${cutoffText(cutoffs.Rusty, language)}. Back starts at ${cutoffText(cutoffs.Back, language)}. `
      + `All three have to be met. Anything below Understanding is Fragments.`,
    'This is separate from the stage you chose, and it does not use your skill scores, because those are judged against that stage.',
    'Languages count words differently, so this is an estimate. It is not a certified level.',
    ...(uncounted ? [uncounted] : []),
  ];
};

/**
 * Everything the speaking level section says for one language. Null when there is no language,
 * which means there are no sessions at all; the section then shows nothing.
 */
export const speakingLevelCopy = (recordings: readonly Recording[], language: string, now = new Date()): SpeakingLevelCopy | null => {
  if (!language) return null;
  const estimate = speakingLevel(recordings, language);
  const uncounted = uncountedText(uncountedSessions(recordings, language), language);

  if (estimate.status === 'too-few') {
    const { counted, remaining } = estimate;
    return {
      heading: {
        main: 'No speaking level yet.',
        detail: remaining === MIN_SESSIONS
          ? `It shows up after ${sessionsWord(remaining)} in ${language}.`
          : `It shows up after ${numberWord(remaining)} more ${remaining === 1 ? 'session' : 'sessions'} in ${language}.`,
      },
      bar: null,
      lines: [
        `Only sessions that stayed on the question and were measured count toward it. `
          + (counted === 0 ? `None of yours count yet.` : `${capitalize(numberWord(counted))} of yours ${counted === 1 ? 'counts' : 'count'} so far.`),
        ...(uncounted ? [uncounted] : []),
      ],
      pending: null,
      basis: [],
      basisTitle: null,
      how: howItWorks(language, null),
    };
  }

  const { level, basis, medians, counted } = estimate;
  const fill = progressWithinLevel(level, medians, language);
  const oneShort = estimate.next && estimate.pointsTo === level && estimate.next.short.length === 1;
  return {
    heading: {
      main: oneShort ? `You speak at ${level}, one measure short of ${estimate.next!.level}.` : `You speak at ${level}.`,
      detail: counted > basis.length
        ? `Based on your last ${basis.length} sessions in ${language}.`
        : `Based on your ${basis.length} sessions in ${language} so far.`,
    },
    bar: { segments: barSegments(level, fill), label: barLabel(level, fill) },
    lines: nextLines(estimate, language),
    pending: pendingText(estimate),
    basis: [...basis].reverse().map(rec => ({
      id: rec.id,
      day: dayLabel(rec.id, now),
      topic: sessionTitle(rec).trim().replace(/[.!?。！？]+$/u, ''),
      numbers: measuresText(measuresOf(rec), language),
    })),
    basisTitle: `The ${basis.length} sessions behind it`,
    how: howItWorks(language, uncounted),
  };
};
