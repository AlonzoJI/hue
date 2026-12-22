import type { KeptItem, WordGap } from '../types';

/** Lowercase, no punctuation, single spaces: for checking that a quote really came from the transcription. */
const normalize = (text: string) =>
  text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

const contains = (haystack: string, needle: string) => {
  const n = normalize(needle);
  return n.length > 0 && ` ${normalize(haystack)} `.includes(` ${n} `);
};

/** Keeps only things they still have whose quote is in their own words, at most 3. */
export const checkKept = (kept: KeptItem[], transcription: string): KeptItem[] =>
  kept.filter(item => contains(transcription, item.quote)).slice(0, 3);

/**
 * Keeps only real gaps, at most 5: what they said must be in the transcription, the right word
 * must differ from it, and the example must use the right word.
 */
export const checkGaps = (gaps: WordGap[], transcription: string): WordGap[] =>
  gaps.filter(gap =>
    contains(transcription, gap.said)
    && normalize(gap.said) !== normalize(gap.word)
    && contains(gap.example, gap.word),
  ).slice(0, 5);
