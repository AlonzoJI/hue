import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkPieces, isWordPiece, lostPieceIndex, MAX_PIECES, pieceEdges, withCheckedPieces } from './sentencePieces';

// Made-up sentences for testing only.
const EXAMPLE = 'Mi tía guardaba el pan en la alacena, junto al café.';
const PIECES = [
  { text: 'Mi tía ', meaning: 'My aunt', note: '' },
  { text: 'guardaba ', meaning: 'used to keep', note: 'Something she did again and again.' },
  { text: 'el pan ', meaning: 'the bread', note: '' },
  { text: 'en la ', meaning: 'in the', note: '' },
  { text: 'alacena, ', meaning: 'cupboard', note: 'The word that got away.' },
  { text: 'junto al café.', meaning: 'next to the coffee', note: '' },
];

describe('checkPieces', () => {
  it('keeps pieces that join back into the exact sentence', () => {
    assert.deepEqual(checkPieces(PIECES, EXAMPLE, 'alacena', 'es'), PIECES);
  });

  it('drops pieces that miss a space', () => {
    const broken = PIECES.map((piece, i) => (i === 0 ? { ...piece, text: 'Mi tía' } : piece));
    assert.equal(checkPieces(broken, EXAMPLE, 'alacena', 'es'), undefined);
  });

  it('drops pieces that change a letter, accent or punctuation mark', () => {
    for (const [index, text] of [[1, 'Guardaba '], [5, 'junto al cafe.'], [4, 'alacena '], [5, 'junto al café']] as const) {
      const changed = PIECES.map((piece, i) => (i === index ? { ...piece, text } : piece));
      assert.equal(checkPieces(changed, EXAMPLE, 'alacena', 'es'), undefined, text);
    }
  });

  it('drops pieces with extra text, missing pieces or pieces out of order', () => {
    assert.equal(checkPieces([...PIECES, { text: ' Sí.', meaning: 'Yes', note: '' }], EXAMPLE, 'alacena', 'es'), undefined);
    assert.equal(checkPieces(PIECES.slice(1), EXAMPLE, 'alacena', 'es'), undefined);
    assert.equal(checkPieces([PIECES[1], PIECES[0], ...PIECES.slice(2)], EXAMPLE, 'alacena', 'es'), undefined);
  });

  it('drops missing, empty or wrongly shaped pieces', () => {
    for (const bad of [undefined, null, [], 'Mi tía', [{ text: EXAMPLE }], [{ text: '', meaning: 'x', note: '' }, ...PIECES]]) {
      assert.equal(checkPieces(bad, EXAMPLE, 'alacena', 'es'), undefined, JSON.stringify(bad));
    }
  });

  it('drops absurdly many pieces, even when they join back', () => {
    const words = (count: number) => Array.from({ length: count }, (_, i) => ({ text: i < count - 1 ? 'sí ' : 'sí', meaning: 'yes', note: '' }));
    const join = (pieces: { text: string }[]) => pieces.map(piece => piece.text).join('');
    assert.equal(checkPieces(words(MAX_PIECES + 1), join(words(MAX_PIECES + 1)), 'sí', 'es'), undefined);
    assert.equal(checkPieces(words(MAX_PIECES), join(words(MAX_PIECES)), 'sí', 'es')?.length, MAX_PIECES);
  });

  it('drops pieces with overlong text, meaning or note', () => {
    const long = (field: 'meaning' | 'note', length: number) =>
      PIECES.map((piece, i) => (i === 0 ? { ...piece, [field]: 'x'.repeat(length) } : piece));
    assert.equal(checkPieces(long('meaning', 81), EXAMPLE, 'alacena', 'es'), undefined);
    assert.equal(checkPieces(long('note', 201), EXAMPLE, 'alacena', 'es'), undefined);
    const longText = 'palabra '.repeat(20);
    assert.equal(checkPieces([{ text: longText, meaning: 'word', note: '' }], longText, 'palabra', 'es'), undefined);
  });

  it('drops pieces when a word has no meaning', () => {
    const blank = PIECES.map((piece, i) => (i === 2 ? { ...piece, meaning: '  ' } : piece));
    assert.equal(checkPieces(blank, EXAMPLE, 'alacena', 'es'), undefined);
  });

  it('allows punctuation on its own without a meaning', () => {
    const pieces = [{ text: 'Sí', meaning: 'Yes', note: '' }, { text: '.', meaning: '', note: '' }];
    assert.deepEqual(checkPieces(pieces, 'Sí.', 'sí', 'es'), pieces);
  });

  it('drops pieces when the word that came back is split across two pieces or missing', () => {
    const split = [...PIECES.slice(0, 4), { text: 'ala', meaning: 'cup', note: '' }, { text: 'cena, ', meaning: 'board', note: '' }, PIECES[5]];
    assert.equal(checkPieces(split, EXAMPLE, 'alacena', 'es'), undefined);
    assert.equal(checkPieces(PIECES, EXAMPLE, 'nevera', 'es'), undefined);
  });

  it('trims meanings and notes and drops any other fields', () => {
    const extra = PIECES.map(piece => ({ ...piece, meaning: ` ${piece.meaning} `, score: 3 }));
    const kept = checkPieces(extra, EXAMPLE, 'alacena', 'es');
    assert.deepEqual(kept, PIECES);
  });

  it('works for a language written without spaces', () => {
    const pieces = [
      { text: '我', meaning: 'I', note: '' },
      { text: '喜欢', meaning: 'like', note: '' },
      { text: '饺子', meaning: 'dumplings', note: 'The word that got away.' },
      { text: '。', meaning: '', note: '' },
    ];
    assert.deepEqual(checkPieces(pieces, '我喜欢饺子。', '饺子', 'zh'), pieces);
  });
});

describe('withCheckedPieces', () => {
  const gap = { said: 'cupboard', word: 'alacena', meaning: 'cupboard', example: EXAMPLE };

  it('keeps the gap and its pieces when they pass', () => {
    assert.deepEqual(withCheckedPieces({ ...gap, pieces: PIECES }, 'es'), { ...gap, pieces: PIECES });
  });

  it('keeps the gap without pieces when they fail or are missing', () => {
    assert.deepEqual(withCheckedPieces({ ...gap, pieces: PIECES.slice(1) }, 'es'), gap);
    assert.deepEqual(withCheckedPieces(gap, 'es'), gap);
    assert.equal('pieces' in withCheckedPieces({ ...gap, pieces: 'nonsense' }, 'es'), false);
  });
});

describe('piece helpers', () => {
  it('finds the piece with the word that came back, at word edges', () => {
    assert.equal(lostPieceIndex(PIECES, 'alacena', 'es'), 4);
    assert.equal(lostPieceIndex(PIECES, 'Alacena', 'es'), 4);
    const inside = [{ text: 'cocinaba ', meaning: 'cooked', note: '' }, { text: 'cocina', meaning: 'kitchen', note: '' }];
    assert.equal(lostPieceIndex(inside, 'cocina', 'es'), 1);
    assert.equal(lostPieceIndex(PIECES, 'nevera', 'es'), -1);
  });

  it('splits a piece into spaces and the part to show as a button', () => {
    assert.deepEqual(pieceEdges('alacena, '), { lead: '', core: 'alacena,', trail: ' ' });
    assert.deepEqual(pieceEdges(' en la '), { lead: ' ', core: 'en la', trail: ' ' });
    assert.deepEqual(pieceEdges('Sí'), { lead: '', core: 'Sí', trail: '' });
  });

  it('knows which pieces have a word in them', () => {
    assert.equal(isWordPiece('café.'), true);
    assert.equal(isWordPiece('12'), true);
    assert.equal(isWordPiece(', '), false);
    assert.equal(isWordPiece('。'), false);
  });
});
