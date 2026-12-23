// A stand-in for Gemini in local work and tests, so no real key or quota is used.
// On only when HUE_FAKE_GEMINI=1, and never in production. The answers are made up for testing.

export const fakeGeminiOn = () =>
  process.env.HUE_FAKE_GEMINI === '1'
  && process.env.VERCEL_ENV !== 'production'
  && process.env.NODE_ENV !== 'production';

interface FakePiece {
  text: string;
  meaning: string;
  note: string;
}

interface FakeAnswer {
  transcription: string;
  gaps: { said: string; word: string; meaning: string; example: string; pieces: FakePiece[] }[];
  kept: { quote: string; note: string }[];
}

/**
 * Which pieces the fake sends with each corrected sentence, so tests can check the app copes with bad ones.
 * - valid: pieces that join back into the sentence exactly.
 * - broken: one space missing, so they no longer join back.
 * - missing: no pieces at all, like an older reply.
 * - many: far more pieces than any sentence needs.
 */
export const FAKE_PIECES_MODES = ['valid', 'broken', 'missing', 'many'] as const;
export type FakePiecesMode = typeof FAKE_PIECES_MODES[number];

let piecesOverride: FakePiecesMode | null = null;

/** Sets the pieces mode for tests. Null goes back to HUE_FAKE_PIECES, or valid when that is not set. */
export const setFakePieces = (mode: FakePiecesMode | null) => {
  piecesOverride = mode;
};

const piecesMode = (): FakePiecesMode => {
  if (piecesOverride) return piecesOverride;
  const fromEnv = process.env.HUE_FAKE_PIECES;
  return FAKE_PIECES_MODES.find(mode => mode === fromEnv) ?? 'valid';
};

const p = (text: string, meaning: string, note = ''): FakePiece => ({ text, meaning, note });
const BACK_NOTE = 'The word that got away, back in its place.';

// Each says something in place of a word that got away, so the strip and words list have data.
// "cocina" appears in two answers so merging the same word from two sessions can be tested.
const ANSWERS: FakeAnswer[] = [
  {
    transcription: 'Cuando era niña, mi abuela cocinaba en la kitchen y yo la ayudaba con las tortillas.',
    gaps: [{
      said: 'kitchen',
      word: 'cocina',
      meaning: 'kitchen',
      example: 'Cuando era niña, mi abuela cocinaba en la cocina y yo la ayudaba con las tortillas.',
      pieces: [
        p('Cuando ', 'When', 'Starts a moment in the past.'),
        p('era niña, ', 'I was a girl', 'Era is the past form for how things were.'),
        p('mi abuela ', 'my grandmother'),
        p('cocinaba ', 'used to cook', 'The ending aba says it happened again and again.'),
        p('en la ', 'in the'),
        p('cocina ', 'kitchen', BACK_NOTE),
        p('y yo la ayudaba ', 'and I helped her', 'La stands for her, your grandmother.'),
        p('con las tortillas.', 'with the tortillas'),
      ],
    }],
    kept: [{ quote: 'mi abuela cocinaba', note: 'The past tense for things that used to happen.' }],
  },
  {
    transcription: 'Los domingos íbamos al mercado y comprábamos, cómo se dice, watermelon y mangos.',
    gaps: [{
      said: 'watermelon',
      word: 'sandía',
      meaning: 'watermelon',
      example: 'Los domingos íbamos al mercado y comprábamos sandía y mangos.',
      pieces: [
        p('Los domingos ', 'On Sundays', 'Los before a day means every week.'),
        p('íbamos ', 'we used to go', 'A habit in the past.'),
        p('al mercado ', 'to the market', 'Al is a and el joined together.'),
        p('y comprábamos ', 'and we used to buy'),
        p('sandía ', 'watermelon', BACK_NOTE),
        p('y mangos.', 'and mangoes'),
      ],
    }],
    kept: [{ quote: 'Los domingos íbamos al mercado', note: 'A habit in the past, said naturally.' }],
  },
  {
    transcription: 'Mi casa tenía una kitchen grande y un patio con flores y mi perro dormía en el sun.',
    gaps: [
      {
        said: 'kitchen',
        word: 'cocina',
        meaning: 'kitchen',
        example: 'Mi casa tenía una cocina grande y un patio con flores.',
        pieces: [
          p('Mi casa ', 'My house'),
          p('tenía ', 'had', 'The past form for how things were.'),
          p('una ', 'a'),
          p('cocina ', 'kitchen', BACK_NOTE),
          p('grande ', 'big', 'It comes after the word it describes.'),
          p('y un patio ', 'and a patio'),
          p('con flores.', 'with flowers'),
        ],
      },
      {
        said: 'sun',
        word: 'sol',
        meaning: 'sun',
        example: 'Mi perro dormía en el sol.',
        pieces: [
          p('Mi perro ', 'My dog'),
          p('dormía ', 'used to sleep', 'A habit in the past.'),
          p('en el ', 'in the'),
          p('sol.', 'sun', BACK_NOTE),
        ],
      },
    ],
    kept: [{ quote: 'un patio con flores', note: 'Describing a place with simple nouns.' }],
  },
];

let answerIndex = 0;

const piecesFor = (pieces: FakePiece[], mode: FakePiecesMode): FakePiece[] | undefined => {
  if (mode === 'missing') return undefined;
  if (mode === 'broken') return pieces.map((piece, i) => (i === 0 ? { ...piece, text: piece.text.trimEnd() } : piece));
  if (mode === 'many') return Array.from({ length: 500 }, () => pieces).flat();
  return pieces;
};

const gapsFor = (answer: FakeAnswer) => {
  const mode = piecesMode();
  return answer.gaps.map(({ pieces, ...gap }) => {
    const sent = piecesFor(pieces, mode);
    return sent ? { ...gap, pieces: sent } : gap;
  });
};

const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

const evaluateReply = () => {
  const answer = ANSWERS[answerIndex % ANSWERS.length];
  answerIndex += 1;
  const otherWords = answer.gaps.length;
  const item = (score: number, feedback: string) => ({ score, feedback });
  return {
    transcription: answer.transcription,
    feedback: {
      grammar: item(72, 'Your past tense was steady.'),
      pronunciation: item(68, 'Clear vowels. Slow down on longer words.'),
      fluency: item(60, 'A few pauses while you searched for words.'),
      vocabulary: item(64, `Try "${answer.gaps[0].word}" next time.`),
      clarity: item(75, 'You answered the question.'),
      challengeWordsUsed: [],
    },
    languageMix: { targetLanguageWords: countWords(answer.transcription) - otherWords, otherWords },
    onTopic: true,
    kept: answer.kept,
    gaps: gapsFor(answer),
  };
};

const wordsReply = (contents: unknown) => {
  let followUps: string[] = [];
  try {
    followUps = JSON.parse(String(contents)).followUps ?? [];
  } catch {
    // Keep the empty list.
  }
  return {
    prompt: '¿Qué recuerdas de la cocina de tu familia?',
    followUps: followUps.map((_, i) => `Pregunta de seguimiento ${i + 1}.`),
    words: [
      { word: 'cocina', meaning: 'kitchen' },
      { word: 'abuela', meaning: 'grandmother' },
      { word: 'olor', meaning: 'smell' },
      { word: 'receta', meaning: 'recipe' },
    ],
  };
};

/** A quarter second of quiet, as Gemini's raw speech format. */
const speechReply = () => ({
  candidates: [{
    content: {
      parts: [{
        inlineData: {
          mimeType: 'audio/L16;codec=pcm;rate=24000',
          data: Buffer.alloc(12_000).toString('base64'),
        },
      }],
    },
  }],
});

interface GenerateParams {
  model: string;
  contents: unknown;
  config?: { responseSchema?: { properties?: Record<string, unknown> }; responseModalities?: unknown[] };
}

/** Has the one method the API uses, with the same shape of reply. */
export const fakeGenAI = {
  models: {
    async generateContent(params: GenerateParams) {
      if (params.config?.responseModalities) return speechReply();
      const isEvaluate = !!params.config?.responseSchema?.properties?.transcription;
      return { text: JSON.stringify(isEvaluate ? evaluateReply() : wordsReply(params.contents)) };
    },
  },
};
