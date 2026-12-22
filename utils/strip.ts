import type { StripShape, WordGap } from '../types';

/** One bar in the answer strip: a word from the transcript, and whether it is one that got away. */
export interface StripWord {
  text: string;
  /** How long the word looks, in character widths. Wide scripts such as Japanese count double. */
  units: number;
  lost: boolean;
}

/** Languages written without spaces between words. They are split with Intl.Segmenter instead. */
const NO_SPACE_LANGUAGES = new Set(['ja', 'zh', 'th', 'lo', 'km', 'my', 'bo']);

const HAS_LETTER = /[\p{L}\p{N}]/u;
const LETTER = /[\p{L}\p{N}\p{M}]/u;
// CJK, Hangul, kana and full-width forms take about two character widths.
const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u;

interface Token { text: string; start: number; end: number; }

const graphemes = (text: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(s => s.segment)
    : [...text];

/** Visible length of a word, leaving out punctuation. */
export const wordUnits = (word: string) => {
  const units = graphemes(word).reduce((sum, g) => (LETTER.test(g) ? sum + (WIDE.test(g) ? 2 : 1) : sum), 0);
  return Math.max(1, units);
};

const baseLanguage = (lang: string) => lang.toLowerCase().split(/[-_]/)[0];

/** False for languages written without spaces between words, such as Japanese. */
export const usesSpaces = (lang: string) => !NO_SPACE_LANGUAGES.has(baseLanguage(lang));

const RIGHT_TO_LEFT = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug']);

/** True for languages written right to left, such as Arabic. */
export const isRightToLeft = (lang: string) => RIGHT_TO_LEFT.has(baseLanguage(lang));

/** Words in the text with their positions. Punctuation on its own is left out. */
export const tokenize = (text: string, lang: string): Token[] => {
  if (!usesSpaces(lang) && typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)]
      .filter(s => s.isWordLike)
      .map(s => ({ text: s.segment, start: s.index, end: s.index + s.segment.length }));
  }
  return [...text.matchAll(/\S+/gu)]
    .filter(m => HAS_LETTER.test(m[0]))
    .map(m => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }));
};

/**
 * Where each phrase appears in the text, ignoring case. In spaced languages a match must start and
 * end at a word edge, so "mango" does not match inside "mangoes".
 */
export const findSpans = (text: string, phrase: string, wordEdges: boolean): [number, number][] => {
  const needle = phrase.trim();
  if (!needle) return [];
  // Lowercasing can change length in a few scripts; then fall back to an exact-case search.
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const sameLength = lowerText.length === text.length && lowerNeedle.length === needle.length;
  const haystack = sameLength ? lowerText : text;
  const target = sameLength ? lowerNeedle : needle;

  const spans: [number, number][] = [];
  let from = 0;
  while (from <= haystack.length - target.length) {
    const at = haystack.indexOf(target, from);
    if (at === -1) break;
    const end = at + target.length;
    const startsClean = at === 0 || !LETTER.test(text[at - 1]);
    const endsClean = end === text.length || !LETTER.test(text[end]);
    if (!wordEdges || (startsClean && endsClean)) spans.push([at, end]);
    from = at + 1;
  }
  return spans;
};

/**
 * The answer as a row of words for the strip. A word is lost when it is part of what the person
 * said in place of a word that got away (a gap's `said`). Gaps that can't be found are ignored.
 */
export const buildStrip = (transcript: string, gaps: readonly WordGap[] | undefined, lang: string): StripWord[] => {
  const tokens = tokenize(transcript, lang);
  const wordEdges = usesSpaces(lang);
  const lostSpans = (gaps ?? []).flatMap(gap => findSpans(transcript, gap.said, wordEdges));
  return tokens.map(token => ({
    text: token.text,
    units: wordUnits(token.text),
    lost: lostSpans.some(([start, end]) => token.start < end && token.end > start),
  }));
};

/** The bars to draw: from the transcript when there is one, otherwise from a saved shape. */
export const stripBars = (
  transcript: string, gaps: readonly WordGap[] | undefined, lang: string, shape?: StripShape,
): Pick<StripWord, 'units' | 'lost'>[] =>
  !transcript.trim() && shape
    ? shape.lengths.map((units, i) => ({ units, lost: !!shape.lost[i] }))
    : buildStrip(transcript, gaps, lang);
