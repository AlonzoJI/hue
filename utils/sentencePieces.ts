import { z } from 'zod';
import type { SentencePiece } from '../types.js';
import { findSpans, usesSpaces } from './strip.js';

// A corrected sentence split into pieces the person can tap. The pieces come from Gemini (or from the
// person's own synced texts), so they are checked before the app shows them: if anything is off, the
// sentence is shown whole, without tapping.

export const MAX_PIECES = 40;
export const MAX_PIECE_TEXT = 120;
export const MAX_PIECE_MEANING = 80;
export const MAX_PIECE_NOTE = 200;

const HAS_WORD = /[\p{L}\p{M}\p{N}]/u;

/** True when the piece has a letter or number in it, so there is something to explain. */
export const isWordPiece = (text: string) => HAS_WORD.test(text);

const pieceSchema = z.object({
  // Not trimmed: the spaces and punctuation are part of the sentence.
  text: z.string().min(1).max(MAX_PIECE_TEXT),
  meaning: z.string().trim().max(MAX_PIECE_MEANING),
  note: z.string().trim().max(MAX_PIECE_NOTE),
});

const piecesSchema = z.array(pieceSchema).min(1).max(MAX_PIECES);

/** Where each piece starts and ends in the sentence the pieces join into. */
const pieceSpans = (pieces: readonly SentencePiece[]) => {
  let at = 0;
  return pieces.map(piece => {
    const start = at;
    at += piece.text.length;
    return [start, at] as const;
  });
};

/**
 * The index of the piece that holds the word that came back, or -1. `lang` is a BCP 47 code such
 * as "es", used to decide whether a match must sit at word edges.
 */
export const lostPieceIndex = (pieces: readonly SentencePiece[], word: string, lang: string) => {
  const sentence = pieces.map(piece => piece.text).join('');
  const span = findSpans(sentence, word, usesSpaces(lang))[0];
  if (!span) return -1;
  return pieceSpans(pieces).findIndex(([start, end]) => start <= span[0] && span[1] <= end);
};

/**
 * The pieces, if they can be trusted: a short list whose text joins back into exactly `example`,
 * where every piece with a word in it has a meaning, and the word that came back sits inside one
 * piece. Otherwise undefined, and the app shows the sentence without tapping.
 */
export const checkPieces = (pieces: unknown, example: string, word: string, lang: string): SentencePiece[] | undefined => {
  const parsed = piecesSchema.safeParse(pieces);
  if (!parsed.success) return undefined;
  const list: SentencePiece[] = parsed.data.map(piece => ({ text: piece.text, meaning: piece.meaning, note: piece.note }));
  if (list.map(piece => piece.text).join('') !== example) return undefined;
  if (list.some(piece => isWordPiece(piece.text) && !piece.meaning)) return undefined;
  if (lostPieceIndex(list, word, lang) === -1) return undefined;
  return list;
};

/** A gap with its pieces checked: kept when they pass, left off when they don't. */
export const withCheckedPieces = <Gap extends { word: string; example: string; pieces?: unknown }>(gap: Gap, lang: string) => {
  const { pieces, ...rest } = gap;
  const checked = checkPieces(pieces, gap.example, gap.word, lang);
  return checked ? { ...rest, pieces: checked } : rest;
};

/** A piece's text as leading spaces, the part to show as a button, and trailing spaces. */
export const pieceEdges = (text: string) => {
  const match = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text)!;
  return { lead: match[1], core: match[2], trail: match[3] };
};
