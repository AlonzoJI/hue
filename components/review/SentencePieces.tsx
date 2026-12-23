import React, { useRef, useState } from 'react';
import type { SentencePiece } from '../../types';
import { isWordPiece, lostPieceIndex, pieceEdges } from '../../utils/sentencePieces';
import { markPhrases, pieceMeaningText } from './reviewCopy';

export interface SentencePiecesProps {
  pieces: SentencePiece[];
  /** The word that came back. Its piece gets the marigold highlight. */
  word: string;
  /** BCP 47 code of the sentence, such as "es". */
  lang: string;
}

/**
 * A corrected sentence in large plain type where each piece is a button. Choosing one shows its
 * meaning and a short note below, in a live region so screen readers hear it too.
 */
const SentencePieces: React.FC<SentencePiecesProps> = ({ pieces, word, lang }) => {
  const [picked, setPicked] = useState<number | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const lost = lostPieceIndex(pieces, word, lang);
  const tappable = pieces.map((piece, i) => (isWordPiece(piece.text) ? i : -1)).filter(i => i >= 0);

  const pick = (index: number) => {
    setPicked(index);
    buttons.current[index]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const at = tappable.indexOf(index);
    const rightToLeft = getComputedStyle(event.currentTarget).direction === 'rtl';
    const forward = rightToLeft ? 'ArrowLeft' : 'ArrowRight';
    const back = rightToLeft ? 'ArrowRight' : 'ArrowLeft';
    let next: number | undefined;
    if (event.key === forward) next = tappable[at + 1];
    else if (event.key === back) next = tappable[at - 1];
    else if (event.key === 'Home') next = tappable[0];
    else if (event.key === 'End') next = tappable[tappable.length - 1];
    else return;
    event.preventDefault();
    if (next !== undefined) pick(next);
  };

  const shown = picked === null ? null : pieces[picked];

  return (
    <div className="review-pieces-wrap">
      <p lang={lang} dir="auto" className="review-example review-pieces">
        {pieces.map((piece, i) => {
          if (!isWordPiece(piece.text)) return <React.Fragment key={i}>{piece.text}</React.Fragment>;
          const { lead, core, trail } = pieceEdges(piece.text);
          const classes = ['review-piece', i === picked && 'review-piece-on'].filter(Boolean).join(' ');
          // Only the word itself is highlighted, not a comma or period that shares its piece.
          const label = i === lost
            ? markPhrases(core, [word], lang).map((part, j) =>
              part.marked ? <span key={j} className="review-piece-back">{part.text}</span> : part.text)
            : core;
          return (
            <React.Fragment key={i}>
              {lead}
              <button
                ref={el => { buttons.current[i] = el; }}
                type="button"
                className={classes}
                aria-pressed={i === picked}
                onClick={() => pick(i)}
                onKeyDown={event => onKeyDown(event, i)}
              >
                {label}
              </button>
              {trail}
            </React.Fragment>
          );
        })}
      </p>
      <p className="review-piece-note" aria-live="polite">
        {shown && (
          <>
            <span className="review-piece-meaning">{pieceMeaningText(shown.meaning)}</span>
            {shown.note && <span className="muted"> {shown.note}</span>}
          </>
        )}
      </p>
    </div>
  );
};

export default SentencePieces;
