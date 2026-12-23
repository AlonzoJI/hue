import { test } from 'node:test';
import assert from 'node:assert/strict';
import { languagesOf, progressPoints, recallHistory, stayingShare, valueOf, withinRange, wordsBackAt, type RecallEvent } from './progress';
import { dayId, session } from './testSessions';

test('staying share is the part of counted words in the language, and missing when none were counted', () => {
  assert.equal(stayingShare({ targetWords: 45, otherWords: 5 }), 90);
  assert.equal(stayingShare({ targetWords: 0, otherWords: 0 }), null);
});

test('sessions without metrics are skipped, never filled in', () => {
  const points = progressPoints([session({ day: 1, noMetrics: true }), session({ day: 2, target: 30, other: 10 })], [], 'Spanish');
  assert.deepEqual(points.map(p => p.at), [dayId(2)]);
  assert.equal(points[0].staying, 75);
});

test('a recording too short for a pace keeps its pace missing', () => {
  const [point] = progressPoints([session({ day: 1, pace: null })], [], 'Spanish');
  assert.equal(point.pace, null);
  assert.equal(valueOf(point, 'pace'), null);
});

test('each language is its own journey, oldest first', () => {
  const sessions = [
    session({ day: 3, language: 'Spanish' }), session({ day: 1, language: 'Spanish' }),
    session({ day: 2, language: 'Tagalog' }),
  ];
  assert.deepEqual(progressPoints(sessions, [], 'Spanish').map(p => p.at), [dayId(1), dayId(3)]);
  assert.deepEqual(progressPoints(sessions, [], 'Tagalog').map(p => p.at), [dayId(2)]);
  assert.deepEqual(languagesOf(sessions), ['Spanish', 'Tagalog']);
});

test('a word is back once it is used after it got away, and stops being back if it goes again', () => {
  const sessions = [
    session({ day: 1, lost: ['nevera'] }),
    session({ day: 2, used: ['nevera'] }),
    session({ day: 3, lost: ['nevera'] }),
    session({ day: 4 }),
  ];
  assert.deepEqual(progressPoints(sessions, [], 'Spanish').map(p => p.wordsBack), [0, 1, 0, 0]);
});

test('a word lost and used in the same session is not back', () => {
  const points = progressPoints([session({ day: 1, lost: ['olla'], used: ['olla'] })], [], 'Spanish');
  assert.equal(points[0].wordsBack, 0);
});

test('saved events count for sessions that came from the account without their transcript', () => {
  const synced = [session({ day: 1 }), session({ day: 2 })].map(rec => ({
    ...rec, transcription: '', feedback: { ...rec.feedback, gaps: undefined, challengeWordsUsed: [] },
  }));
  const saved: RecallEvent[] = [
    { language: 'Spanish', wordKey: 'nevera', sessionId: dayId(1), kind: 'lost', at: dayId(1) },
    { language: 'Spanish', wordKey: 'nevera', sessionId: dayId(2), kind: 'used', at: dayId(2) },
  ];
  assert.deepEqual(progressPoints(synced, saved, 'Spanish').map(p => p.wordsBack), [0, 1]);
});

test('a word lost in a synced session and used in a later local one without saved events is back', () => {
  const synced = session({ day: 1 });
  const lostThere = { ...synced, transcription: '', feedback: { ...synced.feedback, gaps: undefined, challengeWordsUsed: [] } };
  const later = session({ day: 2, used: ['nevera'] });
  const saved: RecallEvent[] = [{ language: 'Spanish', wordKey: 'nevera', sessionId: dayId(1), kind: 'lost', at: dayId(1) }];
  assert.deepEqual(progressPoints([lostThere, later], saved, 'Spanish').map(p => p.wordsBack), [0, 1]);
});

test('an event both saved and worked out from its session counts once', () => {
  const sessions = [session({ day: 1, lost: ['nevera'] }), session({ day: 2, used: ['nevera'] })];
  const events = recallHistory(sessions, [
    { language: 'Spanish', wordKey: 'nevera', sessionId: dayId(1), kind: 'lost', at: dayId(1) },
  ]);
  assert.equal(events.length, 2);
  assert.equal(wordsBackAt(events, 'Spanish', dayId(2)), 1);
});

test('words back in one language ignore the other', () => {
  const events: RecallEvent[] = [
    { language: 'Tagalog', wordKey: 'bahay', sessionId: dayId(1), kind: 'lost', at: dayId(1) },
    { language: 'Tagalog', wordKey: 'bahay', sessionId: dayId(2), kind: 'used', at: dayId(2) },
  ];
  assert.equal(wordsBackAt(events, 'Spanish', dayId(3)), 0);
  assert.equal(wordsBackAt(events, 'Tagalog', dayId(3)), 1);
});

test('a date range keeps both ends', () => {
  const points = progressPoints([1, 2, 3, 4].map(day => session({ day })), [], 'Spanish');
  assert.deepEqual(withinRange(points, dayId(2), dayId(3)).map(p => p.at), [dayId(2), dayId(3)]);
  assert.equal(withinRange(points).length, 4);
});
