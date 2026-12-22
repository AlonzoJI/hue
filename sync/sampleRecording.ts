import type { Recording } from '../types';

// A finished session like the fake Gemini's, for tests. Every private string is distinct, so a test
// can look for each one in a payload.

export const PRIVATE_TEXTS = {
  transcription: 'Cuando era niña, mi abuela guardaba todo en the fridge y cantaba boleros.',
  said: 'the fridge',
  example: 'Mi abuela guardaba todo en la nevera.',
  quote: 'mi abuela guardaba todo',
  note: 'The past tense for habits, said naturally.',
  grammar: 'Your past tense was steady.',
  pronunciation: 'Clear vowels. Slow down on longer words.',
  fluency: 'A few pauses while you searched.',
  vocabulary: 'Try nevera next time.',
  clarity: 'You answered the question.',
  practice: 'You used abuela well in a full sentence.',
  name: 'Rosa Private',
  variety: 'Guatemalan',
};

export const sampleRecording = (id = '2026-12-20T18:04:05.000Z', overrides: Partial<Recording> = {}): Recording => ({
  id,
  prompt: 'Describe a meal you remember from the time you spoke this language every day.',
  transcription: PRIVATE_TEXTS.transcription,
  feedback: {
    grammar: { score: 72, feedback: PRIVATE_TEXTS.grammar },
    pronunciation: { score: 68, feedback: PRIVATE_TEXTS.pronunciation },
    fluency: { score: 60, feedback: PRIVATE_TEXTS.fluency },
    vocabulary: { score: 64, feedback: PRIVATE_TEXTS.vocabulary },
    clarity: { score: 75, feedback: PRIVATE_TEXTS.clarity },
    overallScore: 67.8,
    challengeWordsUsed: [
      { word: 'abuela', used: true, feedback: PRIVATE_TEXTS.practice },
      { word: 'receta', used: false, feedback: '' },
    ],
    targetShare: 86,
    kept: [{ quote: PRIVATE_TEXTS.quote, note: PRIVATE_TEXTS.note }],
    gaps: [{ said: PRIVATE_TEXTS.said, word: 'Nevera', meaning: 'refrigerator', example: PRIVATE_TEXTS.example }],
  },
  date: '12/20/2026, 6:04:05 PM',
  targetLanguage: 'Spanish',
  challengeWords: ['abuela', 'receta'],
  proficiencyLevel: 'Rusty',
  background: { origin: 'home', gap: '5-15', variety: PRIVATE_TEXTS.variety },
  metrics: {
    durationSeconds: 41.23,
    targetWords: 12,
    otherWords: 2,
    targetWordsPerMinute: 17.46,
    onTopic: true,
    topicId: 'food',
    scoringVersion: 2,
  },
  ...overrides,
});
