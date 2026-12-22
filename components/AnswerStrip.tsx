import React, { useMemo } from 'react';
import type { StripShape, WordGap } from '../types';
import { isRightToLeft, stripBars } from '../utils/strip';
import { color } from '../ui/theme';

/**
 * Sizes from the design.
 * - small: the last session on the practice screen (bars 20px high).
 * - row: one line in History that never wraps (22px). When the line is too narrow, every bar
 *   shrinks by the same share, so the whole answer and its lost words stay in view.
 * - large: the review (34px).
 */
const SIZES = {
  small: { height: 20, perUnit: 4, base: 3, rowGap: 4, columnGap: 3, wrap: true },
  row: { height: 22, perUnit: 4, base: 3, rowGap: 0, columnGap: 3, wrap: false },
  large: { height: 34, perUnit: 7, base: 4, rowGap: 6, columnGap: 4, wrap: true },
} as const;

/** Very long words stop growing, so one word can't fill a whole line. */
const MAX_UNITS = 16;

interface Props {
  transcript: string;
  gaps?: readonly WordGap[];
  /** Language code of the answer, such as "es" or "ja". Decides how words are split. */
  lang: string;
  size?: keyof typeof SIZES;
  /**
   * Read out to screen readers. Leave it out when the words around the strip already say the
   * same thing; the strip is then hidden from screen readers.
   */
  label?: string;
  /**
   * The strip as saved shapes, for a session that came from the account without its transcript.
   * Used only when there is no transcript.
   */
  shape?: StripShape;
}

/** The answer as a strip: each bar is a word, as wide as the word is long. Lost words are marigold. */
const AnswerStrip: React.FC<Props> = ({ transcript, gaps, lang, size = 'small', label, shape }) => {
  const words = useMemo(() => stripBars(transcript, gaps, lang, shape), [transcript, gaps, lang, shape]);
  const s = SIZES[size];

  return (
    <div
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      // Right-to-left answers fill the strip from the right, like the text.
      dir={isRightToLeft(lang) ? 'rtl' : 'ltr'}
      style={{
        display: 'flex',
        flexWrap: s.wrap ? 'wrap' : 'nowrap',
        overflow: s.wrap ? undefined : 'hidden',
        gap: `${s.rowGap}px ${s.columnGap}px`,
        minWidth: 0,
      }}
    >
      {words.map((word, i) => {
        const width = Math.min(word.units, MAX_UNITS) * s.perUnit + s.base;
        return (
          <span
            key={i}
            style={{
              display: 'block',
              // Wrapping strips keep their sizes. A single line shrinks in proportion instead of hiding words.
              flex: s.wrap ? 'none' : `0 1 ${width}px`,
              minWidth: s.wrap ? undefined : 1,
              height: s.height,
              width,
              background: word.lost ? color.marigold : color.ink,
            }}
          />
        );
      })}
    </div>
  );
};

/** A plain sentence for screen readers that describes a strip. */
export const stripLabel = (wordCount: number, lostCount: number) => {
  const words = `${wordCount} ${wordCount === 1 ? 'word' : 'words'}`;
  if (lostCount === 0) return `Your answer as a strip of ${words}. Each bar is a word.`;
  const lost = lostCount === 1 ? 'the yellow one got away' : `the ${lostCount} yellow ones got away`;
  return `Your answer as a strip of ${words}. Each bar is a word, and ${lost}.`;
};

export default AnswerStrip;

/** The screen-reader sentence for a transcript's strip. */
export const stripLabelFor = (transcript: string, gaps: readonly WordGap[] | undefined, lang: string, shape?: StripShape) => {
  const words = stripBars(transcript, gaps, lang, shape);
  return stripLabel(words.length, words.filter(word => word.lost).length);
};
