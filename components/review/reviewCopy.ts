import type { AIFeedback, Recording } from '../../types';
import { findSpans, usesSpaces } from '../../utils/strip';
import { wordsGotAway } from '../../utils/sessions';

/** The five skills in the order the app shows them everywhere. */
export const SKILL_NAMES = [
  ['grammar', 'Grammar'],
  ['pronunciation', 'Pronunciation'],
  ['fluency', 'Fluency'],
  ['vocabulary', 'Vocabulary'],
  ['clarity', 'Clarity'],
] as const;

/** Below this share of target-language words, scoring lowers every skill. Matches utils/scoring.ts. */
const FULL_CREDIT_PERCENT = 70;

/** A piece of text, and whether it is one of the phrases being marked. */
export interface Piece {
  text: string;
  marked: boolean;
}

/**
 * Splits text into plain and marked pieces, matching phrases the same way as the answer strip.
 * Overlapping matches merge.
 */
export const markPhrases = (text: string, phrases: readonly string[], lang: string): Piece[] => {
  const wordEdges = usesSpaces(lang);
  const spans = phrases.flatMap(phrase => findSpans(text, phrase, wordEdges));

  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([...span]);
  }

  const pieces: Piece[] = [];
  let at = 0;
  for (const [start, end] of merged) {
    if (start > at) pieces.push({ text: text.slice(at, start), marked: false });
    pieces.push({ text: text.slice(start, end), marked: true });
    at = end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), marked: false });
  return pieces;
};

/** "One word got away.", "Three words got away." or "No words got away." */
export const gapsText = wordsGotAway;

/** The skill with the highest score. The first one wins a tie. */
export const strongestSkill = (feedback: AIFeedback) =>
  SKILL_NAMES.reduce((best, skill) => (feedback[skill[0]].score > feedback[best[0]].score ? skill : best))[1];

/** The main point of the review in plain words, from this session's own numbers. */
export const mainPoint = (recording: Recording) => {
  const { feedback, metrics } = recording;
  if (metrics && !metrics.onTopic) return 'This answer went off the question.';
  if (feedback.targetShare !== undefined && feedback.targetShare < 50) return 'Most of your words were in another language.';
  const score = Math.round(feedback.overallScore);
  if (score >= 85) return 'That came out clearly.';
  if (score >= 70) return 'You got your point across.';
  if (score >= 50) return 'You got part of it across.';
  return 'This one was hard going.';
};

/** The gray half of the heading. Older sessions have no saved gaps, so they never mention lost words. */
export const headingDetail = (recording: Recording) => {
  const gaps = recording.feedback.gaps;
  if (gaps) return gapsText(gaps.length);
  return `${strongestSkill(recording.feedback)} was your strongest skill.`;
};

/** What the big number means. Only sessions scored with the current rules are called an average. */
export const scoreNote = (recording: Recording) => {
  const { feedback, metrics, targetLanguage } = recording;
  const base = metrics?.scoringVersion
    ? 'Your score out of 100, the average of the five skills below.'
    : 'Your score out of 100.';
  const lowShare = metrics?.scoringVersion && feedback.targetShare !== undefined && feedback.targetShare < FULL_CREDIT_PERCENT;
  return lowShare
    ? `${base} Scores go down when less than ${FULL_CREDIT_PERCENT}% of your words are in ${targetLanguage}.`
    : base;
};

const formatRate = (rate: number) => String(Math.round(rate * 10) / 10);

/** "You stayed in Spanish for 94% of your words, at 61 words a minute." Parts with no saved number are left out. */
export const languageLine = (recording: Recording): string | null => {
  const share = recording.feedback.targetShare;
  const rate = recording.metrics?.targetWordsPerMinute;
  const language = recording.targetLanguage;
  const hasRate = typeof rate === 'number';
  if (share !== undefined) {
    return `You stayed in ${language} for ${Math.round(share)}% of your words${hasRate ? `, at ${formatRate(rate)} words a minute` : ''}.`;
  }
  if (hasRate) return `You spoke ${formatRate(rate)} ${language} words a minute.`;
  return null;
};

/** "means the fridge." from a meaning that may or may not end in a period. */
export const meaningText = (meaning: string) => `means ${meaning.trim().replace(/[.。]+$/u, '')}.`;

/** "Kitchen." from "kitchen": a piece's meaning written as a short sentence of its own. */
export const pieceMeaningText = (meaning: string) => {
  const trimmed = meaning.trim();
  if (!trimmed) return '';
  const capital = trimmed[0].toLocaleUpperCase('en') + trimmed.slice(1);
  return /[.!?。]$/u.test(capital) ? capital : `${capital}.`;
};
