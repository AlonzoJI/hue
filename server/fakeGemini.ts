// A stand-in for Gemini in local work and tests, so no real key or quota is used.
// On only when HUE_FAKE_GEMINI=1, and never in production. The answers are made up for testing.

export const fakeGeminiOn = () =>
  process.env.HUE_FAKE_GEMINI === '1'
  && process.env.VERCEL_ENV !== 'production'
  && process.env.NODE_ENV !== 'production';

interface FakeAnswer {
  transcription: string;
  gaps: { said: string; word: string; meaning: string; example: string }[];
  kept: { quote: string; note: string }[];
}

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
    }],
    kept: [{ quote: 'Los domingos íbamos al mercado', note: 'A habit in the past, said naturally.' }],
  },
  {
    transcription: 'Mi casa tenía una kitchen grande y un patio con flores y mi perro dormía en el sun.',
    gaps: [
      { said: 'kitchen', word: 'cocina', meaning: 'kitchen', example: 'Mi casa tenía una cocina grande y un patio con flores.' },
      { said: 'sun', word: 'sol', meaning: 'sun', example: 'Mi perro dormía en el sol.' },
    ],
    kept: [{ quote: 'un patio con flores', note: 'Describing a place with simple nouns.' }],
  },
];

let answerIndex = 0;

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
    gaps: answer.gaps,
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
