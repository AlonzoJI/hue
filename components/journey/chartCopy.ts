import { valueOf, type Measure, type ProgressPoint } from '../../progress/progress';

// Words for the journey chart, worked out from progress points. Plain functions, no React, so every
// sentence the chart shows can be tested against the numbers behind it.

export type RangeKey = 'all' | '90' | '30';

export const RANGES: { value: RangeKey; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: '90', label: 'Last 90 days' },
  { value: '30', label: 'Last 30 days' },
];

const DAY_MS = 86_400_000;

/** The ISO time a range starts at, or undefined for all time. */
export const rangeStart = (range: RangeKey, now: Date): string | undefined =>
  range === 'all' ? undefined : new Date(now.getTime() - Number(range) * DAY_MS).toISOString();

/** "in the last 30 days", or nothing for all time. Used inside sentences. */
const rangePhrase = (range: RangeKey) => (range === 'all' ? '' : `in the last ${range} days`);

const languageOrDefault = (language: string) => language || 'the language';

/** The name on each measure's tab. */
export const measureName = (measure: Measure, language: string) =>
  measure === 'staying' ? `Staying in ${languageOrDefault(language)}`
    : measure === 'pace' ? 'Speaking pace'
      : 'Words back';

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const capitalCount = (count: number) => COUNT_WORDS[count] ?? String(count);
const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** A value as it sits above a bar: "72%", "41", "3". */
export const shortValue = (measure: Measure, value: number | null) => {
  if (value === null) return 'none';
  return measure === 'staying' ? `${Math.round(value)}%` : String(Math.round(value));
};

/** A value in plain words for one session. */
export const valueSentence = (measure: Measure, value: number | null, language: string) => {
  const lang = languageOrDefault(language);
  if (measure === 'staying') {
    return value === null ? `No words were counted, so there is no share in ${lang}.` : `${Math.round(value)}% of your words were in ${lang}.`;
  }
  if (measure === 'pace') {
    return value === null ? 'Too short to work out a pace.' : `${Math.round(value)} words in ${lang} a minute.`;
  }
  const back = Math.round(value ?? 0);
  return back === 0 ? 'No words back yet by this session.' : `${capitalCount(back)} ${plural(back, 'word', 'words')} back by this session.`;
};

/** What the height of a bar means, with its unit, for the line under the chart. */
export const scaleText = (measure: Measure, language: string, max: number) => {
  const lang = languageOrDefault(language);
  if (measure === 'staying') return `Each bar is one session, oldest on the left. Its height is the share of your words that were in ${lang}, from 0 to 100%.`;
  if (measure === 'pace') return `Each bar is one session, oldest on the left. Its height is how many words in ${lang} you said a minute. The top line is ${max} words a minute.`;
  return `Each bar is one session, oldest on the left. Its height is how many words were back by then. The top line is ${max} ${plural(max, 'word', 'words')}.`;
};

/** The label on the chart's top line: "100%", "60 words a minute", "5 words". */
export const scaleTopLabel = (measure: Measure, max: number) =>
  measure === 'staying' ? '100%' : measure === 'pace' ? `${max} words a minute` : `${max} ${plural(max, 'word', 'words')}`;

/** The top of the scale: 100 for staying, otherwise a round number just above the highest value. */
export const scaleMax = (measure: Measure, values: readonly (number | null)[]) => {
  if (measure === 'staying') return 100;
  const highest = Math.max(0, ...values.filter((value): value is number => value !== null));
  if (measure === 'wordsBack') return highest <= 5 ? 5 : Math.ceil(highest / 5) * 5;
  return highest <= 10 ? 10 : Math.ceil(highest / 10) * 10;
};

/** Why some sessions have no bar. Null when every session in range is on the chart. */
export const skippedText = (skipped: number) =>
  skipped === 0 ? null
    : `${capitalCount(skipped)} ${plural(skipped, 'session is', 'sessions are')} not on the chart because ${plural(skipped, 'it was', 'they were')} recorded before Hue started measuring how you speak. ${plural(skipped, 'It is', 'They are')} still in History.`;

/** Why some bars are empty on the pace chart. Null when none are. */
export const noPaceText = (count: number) =>
  count === 0 ? null
    : `${capitalCount(count)} ${plural(count, 'session was', 'sessions were')} too short to work out a pace, so ${plural(count, 'it has', 'they have')} no bar.`;

export interface Headline {
  main: string;
  detail: string;
}

export interface HeadlineInput {
  /** Points in the chosen language and range, oldest first. */
  points: readonly ProgressPoint[];
  measure: Measure;
  language: string;
  range: RangeKey;
  /** Sessions in the language and range without metrics. */
  skipped: number;
  /** Every session in the language, with or without metrics, in any range. */
  sessionsInLanguage: number;
}

/**
 * Below these changes the two ends count as about the same, so ordinary ups and downs between
 * sessions are not called progress. Staying is in percentage points; pace is a share of the start.
 */
const STAYING_STEADY_POINTS = 5;
const PACE_STEADY_SHARE = 0.1;
const PACE_STEADY_MIN = 3;

/** With this many sessions or more, compare the first three with the last three, not one with one. */
const AVERAGE_FROM = 6;
const AVERAGE_OF = 3;

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

type Direction = 'up' | 'same' | 'down';

const directionOf = (measure: Measure, start: number, end: number): Direction => {
  const change = end - start;
  const steady = measure === 'staying' ? STAYING_STEADY_POINTS
    : measure === 'pace' ? Math.max(PACE_STEADY_MIN, start * PACE_STEADY_SHARE)
      : 0;
  if (Math.abs(change) <= steady) return 'same';
  return change > 0 ? 'up' : 'down';
};

const withRange = (sentence: string, range: RangeKey) => {
  const phrase = rangePhrase(range);
  return phrase ? `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}, ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}` : sentence;
};

const emptyHeadline = ({ points, range, skipped, sessionsInLanguage }: HeadlineInput): Headline | null => {
  if (points.length > 0) return null;
  if (sessionsInLanguage === 0) {
    return { main: 'Nothing to show yet.', detail: 'Each session you answer shows up here.' };
  }
  if (skipped > 0) {
    return {
      main: 'Nothing to show yet.',
      detail: `Your ${skipped === 1 ? 'session' : `${skipped} sessions`} ${rangePhrase(range) ? `${rangePhrase(range)} ` : ''}${skipped === 1 ? 'was' : 'were'} recorded before Hue started measuring how you speak. Your next one will show here.`,
    };
  }
  return { main: `No sessions ${rangePhrase(range)}.`, detail: 'Choose a longer time to see earlier ones.' };
};

const stayingHeadline = (values: number[], language: string, range: RangeKey): Headline => {
  const lang = languageOrDefault(language);
  if (values.length === 1) {
    return {
      main: `${Math.round(values[0])}% of what you said stayed in ${lang}.`,
      detail: withRange('That is from one session. After another, you can see how it changes.', range),
    };
  }
  const { start, end, from, to } = ends(values);
  const startText = `${Math.round(start)}% of your words ${from}`;
  const endText = `${Math.round(end)}% ${to}`;
  const direction = directionOf('staying', start, end);
  if (direction === 'up') return { main: `More of what you say stays in ${lang}.`, detail: withRange(`From ${startText} to ${endText}.`, range) };
  if (direction === 'down') return { main: `Less of what you say has stayed in ${lang} lately.`, detail: withRange(`From ${startText} to ${endText}.`, range) };
  return { main: `You stay in ${lang} about as much as before.`, detail: withRange(`${capitalFirst(startText)}, and ${endText}.`, range) };
};

const paceHeadline = (values: number[], language: string, range: RangeKey, unmeasured: number): Headline => {
  const lang = languageOrDefault(language);
  if (values.length === 0) {
    return {
      main: `Your ${unmeasured === 1 ? 'session was' : 'sessions were'} too short to work out a pace.`,
      detail: 'A pace shows once an answer runs for a while.',
    };
  }
  if (values.length === 1) {
    return {
      main: `You spoke ${Math.round(values[0])} words in ${lang} a minute.`,
      detail: withRange('That is from one session. After another, you can see how it changes.', range),
    };
  }
  const { start, end, from, to } = ends(values);
  const startText = `${Math.round(start)} words a minute ${from}`;
  const endText = `${Math.round(end)} ${to}`;
  const direction = directionOf('pace', start, end);
  if (direction === 'up') return { main: `You speak ${lang} faster than at the start.`, detail: withRange(`From ${startText} to ${endText}.`, range) };
  if (direction === 'down') return { main: `You have spoken ${lang} a bit more slowly lately.`, detail: withRange(`From ${startText} to ${endText}.`, range) };
  return { main: `Your pace in ${lang} is about the same as before.`, detail: withRange(`${capitalFirst(startText)}, and ${endText}.`, range) };
};

const wordsBackHeadline = (values: number[], range: RangeKey): Headline => {
  const start = Math.round(values[0]);
  const end = Math.round(values[values.length - 1]);
  const whatBackMeans = 'A word is back when it got away in one session and you used it in a later one.';
  if (end === 0 && start === 0) return { main: 'No words are back yet.', detail: whatBackMeans };
  const endWords = `${capitalCount(end)} ${plural(end, 'word is', 'words are')} back`;
  const whatGoingAgainMeans = 'A word stops counting when it gets away again. Using it in a later session brings it back.';
  const peak = Math.round(Math.max(...values));
  if (end > start) {
    const sinceWhen = range === 'all' ? 'your first session' : `your first session in the last ${range} days`;
    const upFrom = start === 0 ? '' : `Up from ${start} at ${sinceWhen}. `;
    if (peak > end) return { main: `${endWords}.`, detail: `${upFrom}There were ${peak} at most. ${whatGoingAgainMeans}` };
    return { main: `${endWords}.`, detail: `${upFrom}${whatBackMeans}` };
  }
  // One session has nothing to compare with.
  if (values.length === 1) return { main: `${endWords}.`, detail: whatBackMeans };
  if (end === start) {
    return { main: `${endWords}.`, detail: withRange(`The same number as at the start. ${whatBackMeans}`, range) };
  }
  return {
    main: `${endWords}, down from ${start}.`,
    detail: whatGoingAgainMeans,
  };
};

const capitalFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The two ends to compare, and how to name them. Averages three at each end once there are enough. */
const ends = (values: number[]) => {
  if (values.length >= AVERAGE_FROM) {
    return {
      start: mean(values.slice(0, AVERAGE_OF)),
      end: mean(values.slice(-AVERAGE_OF)),
      from: `in your first ${AVERAGE_OF} sessions`,
      to: `in your last ${AVERAGE_OF}`,
    };
  }
  return { start: values[0], end: values[values.length - 1], from: 'in your first session', to: 'in your latest' };
};

/**
 * The page's headline for one measure, language and range. It says what the numbers show,
 * including when they are flat or going down, and never more than that.
 */
export const headlineFor = (input: HeadlineInput): Headline => {
  const empty = emptyHeadline(input);
  if (empty) return empty;
  const { points, measure, language, range } = input;
  const values = points.map(point => valueOf(point, measure)).filter((value): value is number => value !== null);
  if (measure === 'pace') return paceHeadline(values, language, range, points.length - values.length);
  if (measure === 'wordsBack') return wordsBackHeadline(values, range);
  if (values.length === 0) {
    return { main: 'Nothing to show yet.', detail: 'No words were counted in these sessions.' };
  }
  return stayingHeadline(values, language, range);
};
