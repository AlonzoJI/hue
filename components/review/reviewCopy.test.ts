import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AIFeedback, Recording } from '../../types';
import { isRightToLeft } from '../../utils/strip';
import { gapsText, headingDetail, languageLine, mainPoint, markPhrases, meaningText, pieceMeaningText, scoreNote, strongestSkill } from './reviewCopy';

const skill = (score: number) => ({ score, feedback: '' });
const feedback = (overrides: Partial<AIFeedback> = {}): AIFeedback => ({
  grammar: skill(80), pronunciation: skill(70), fluency: skill(90), vocabulary: skill(60), clarity: skill(90),
  overallScore: 78, challengeWordsUsed: [], ...overrides,
});
const recording = (overrides: Partial<Recording> = {}): Recording => ({
  id: '2026-12-20T10:00:00.000Z', prompt: 'q', transcription: 't', feedback: feedback(), date: '',
  targetLanguage: 'Spanish', challengeWords: [], proficiencyLevel: 'Rusty', ...overrides,
});
const metrics = { durationSeconds: 60, targetWords: 50, otherWords: 2, targetWordsPerMinute: 50, onTopic: true, topicId: 'food', scoringVersion: 1 };

test('markPhrases marks whole words only in spaced languages', () => {
  assert.deepEqual(markPhrases('mangoes and a mango', ['mango'], 'en'), [
    { text: 'mangoes and a ', marked: false },
    { text: 'mango', marked: true },
  ]);
});

test('markPhrases ignores case and merges overlaps', () => {
  assert.deepEqual(markPhrases('Put it in The Fridge now', ['the fridge', 'fridge'], 'es'), [
    { text: 'Put it in ', marked: false },
    { text: 'The Fridge', marked: true },
    { text: ' now', marked: false },
  ]);
});

test('markPhrases finds phrases inside Japanese text', () => {
  assert.deepEqual(markPhrases('冷蔵庫に入れた', ['冷蔵庫'], 'ja'), [
    { text: '冷蔵庫', marked: true },
    { text: 'に入れた', marked: false },
  ]);
});

test('markPhrases leaves text alone when nothing matches', () => {
  assert.deepEqual(markPhrases('hola', ['', 'adiós'], 'es'), [{ text: 'hola', marked: false }]);
  assert.deepEqual(markPhrases('', ['x'], 'es'), []);
});

test('gapsText counts in plain words', () => {
  assert.equal(gapsText(0), 'No words got away.');
  assert.equal(gapsText(1), 'One word got away.');
  assert.equal(gapsText(3), 'Three words got away.');
  assert.equal(gapsText(12), '12 words got away.');
});

test('old sessions never mention lost words', () => {
  assert.equal(headingDetail(recording()), 'Fluency was your strongest skill.');
  assert.equal(headingDetail(recording({ feedback: feedback({ gaps: [] }) })), 'No words got away.');
  assert.equal(strongestSkill(feedback()), 'Fluency');
});

test('mainPoint follows the topic, the language mix and the score', () => {
  assert.equal(mainPoint(recording({ metrics: { ...metrics, onTopic: false } })), 'This answer went off the question.');
  assert.equal(mainPoint(recording({ feedback: feedback({ targetShare: 40 }) })), 'Most of your words were in another language.');
  assert.equal(mainPoint(recording({ feedback: feedback({ overallScore: 92 }) })), 'That came out clearly.');
  assert.equal(mainPoint(recording({ feedback: feedback({ overallScore: 30 }) })), 'This one was hard going.');
});

test('scoreNote only calls the score an average for measured sessions', () => {
  assert.equal(scoreNote(recording()), 'Your score out of 100.');
  assert.equal(scoreNote(recording({ metrics })), 'Your score out of 100, the average of the five skills below.');
  assert.match(scoreNote(recording({ metrics, feedback: feedback({ targetShare: 60 }) })), /less than 70% of your words are in Spanish/);
});

test('languageLine uses only saved numbers', () => {
  assert.equal(languageLine(recording()), null);
  assert.equal(languageLine(recording({ feedback: feedback({ targetShare: 94 }) })), 'You stayed in Spanish for 94% of your words.');
  assert.equal(
    languageLine(recording({ feedback: feedback({ targetShare: 94 }), metrics: { ...metrics, targetWordsPerMinute: 61.3 } })),
    'You stayed in Spanish for 94% of your words, at 61.3 words a minute.',
  );
  assert.equal(
    languageLine(recording({ feedback: feedback({ targetShare: 94 }), metrics: { ...metrics, targetWordsPerMinute: null } })),
    'You stayed in Spanish for 94% of your words.',
  );
});

test('meaningText adds one period', () => {
  assert.equal(meaningText('the fridge.'), 'means the fridge.');
  assert.equal(meaningText(' to taste '), 'means to taste.');
});

test('isRightToLeft knows Arabic', () => {
  assert.equal(isRightToLeft('ar'), true);
  assert.equal(isRightToLeft('es'), false);
});

test('a piece meaning reads as a short sentence', () => {
  assert.equal(pieceMeaningText('kitchen'), 'Kitchen.');
  assert.equal(pieceMeaningText(' used to cook '), 'Used to cook.');
  assert.equal(pieceMeaningText('In the.'), 'In the.');
  assert.equal(pieceMeaningText('Why?'), 'Why?');
  assert.equal(pieceMeaningText(''), '');
});
