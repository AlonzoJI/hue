import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressPoints, type RecallEvent } from '../../progress/progress';
import { dayId, session, type SessionSpec } from '../../progress/testSessions';
import { headlineFor, noPaceText, rangeStart, scaleMax, skippedText, valueSentence, type HeadlineInput } from './chartCopy';
import { indexAt, nextIndex } from './chartNav';

const pointsOf = (specs: SessionSpec[], saved: RecallEvent[] = [], language = 'Spanish') =>
  progressPoints(specs.map(session), saved, language);

const input = (specs: SessionSpec[], over: Partial<HeadlineInput> = {}): HeadlineInput => ({
  points: pointsOf(specs),
  measure: 'staying',
  language: 'Spanish',
  range: 'all',
  skipped: 0,
  sessionsInLanguage: specs.length,
  ...over,
});

test('staying going up says more stays in the language, with both numbers', () => {
  const h = headlineFor(input([{ day: 1, target: 50, other: 50 }, { day: 2, target: 80, other: 20 }]));
  assert.equal(h.main, 'More of what you say stays in Spanish.');
  assert.equal(h.detail, 'From 50% of your words in your first session to 80% in your latest.');
});

test('staying flat says about the same, never progress', () => {
  const h = headlineFor(input([{ day: 1, target: 70, other: 30 }, { day: 2, target: 72, other: 28 }]));
  assert.equal(h.main, 'You stay in Spanish about as much as before.');
  assert.equal(h.detail, '70% of your words in your first session, and 72% in your latest.');
});

test('staying going down says so plainly', () => {
  const h = headlineFor(input([{ day: 1, target: 90, other: 10 }, { day: 2, target: 60, other: 40 }]));
  assert.equal(h.main, 'Less of what you say has stayed in Spanish lately.');
  assert.match(h.detail, /From 90% .* to 60%/);
});

test('with six or more sessions, the first three are compared with the last three', () => {
  // One odd session at the end must not turn a rise into a fall.
  const shares = [40, 45, 50, 80, 85, 30];
  const h = headlineFor(input(shares.map((share, i) => ({ day: i + 1, target: share, other: 100 - share }))));
  assert.equal(h.main, 'More of what you say stays in Spanish.');
  assert.equal(h.detail, 'From 45% of your words in your first 3 sessions to 65% in your last 3.');
});

test('pace up, flat and down', () => {
  const up = headlineFor(input([{ day: 1, pace: 20 }, { day: 2, pace: 40 }], { measure: 'pace' }));
  assert.equal(up.main, 'You speak Spanish faster than at the start.');
  assert.equal(up.detail, 'From 20 words a minute in your first session to 40 in your latest.');
  const flat = headlineFor(input([{ day: 1, pace: 40 }, { day: 2, pace: 42 }], { measure: 'pace' }));
  assert.equal(flat.main, 'Your pace in Spanish is about the same as before.');
  const down = headlineFor(input([{ day: 1, pace: 40 }, { day: 2, pace: 25 }], { measure: 'pace' }));
  assert.equal(down.main, 'You have spoken Spanish a bit more slowly lately.');
});

test('sessions too short for a pace are left out of the comparison, not counted as zero', () => {
  const h = headlineFor(input([{ day: 1, pace: 30 }, { day: 2, pace: null }, { day: 3, pace: 31 }], { measure: 'pace' }));
  assert.equal(h.main, 'Your pace in Spanish is about the same as before.');
  const none = headlineFor(input([{ day: 1, pace: null }], { measure: 'pace' }));
  assert.equal(none.main, 'Your session was too short to work out a pace.');
});

test('words back: none, up, steady and down', () => {
  const none = headlineFor(input([{ day: 1 }, { day: 2 }], { measure: 'wordsBack' }));
  assert.equal(none.main, 'No words are back yet.');

  const up = headlineFor(input([{ day: 1, lost: ['nevera', 'olla'] }, { day: 2, used: ['nevera', 'olla'] }], { measure: 'wordsBack' }));
  assert.equal(up.main, 'Two words are back.');

  // Up from the first session, but below the most there were: both are said.
  const specs: SessionSpec[] = [{ day: 1, lost: ['nevera', 'olla'] }, { day: 2, used: ['nevera', 'olla'] }, { day: 3, lost: ['olla'] }];
  const dipped = headlineFor(input(specs, { measure: 'wordsBack' }));
  assert.equal(dipped.main, 'One word is back.');
  assert.match(dipped.detail, /^There were 2 at most\. A word stops counting when it gets away again/);

  // Down from the start of the range.
  const down = headlineFor({ ...input(specs, { measure: 'wordsBack', range: '30' }), points: pointsOf(specs).slice(1) });
  assert.equal(down.main, 'One word is back, down from 2.');
  assert.doesNotMatch(down.detail, /should|must|failed/i);
});

test('words back in a range start from the count at the first session in that range', () => {
  const specs: SessionSpec[] = [{ day: 1, lost: ['nevera', 'olla'] }, { day: 2, used: ['nevera'] }, { day: 3, used: ['olla'] }];
  const all = pointsOf(specs);
  const h = headlineFor({ points: all.slice(1), measure: 'wordsBack', language: 'Spanish', range: '30', skipped: 0, sessionsInLanguage: 3 });
  assert.equal(h.main, 'Two words are back.');
  assert.match(h.detail, /^Up from 1 at your first session in the last 30 days\./);
});

test('one session says it is one, and claims no change', () => {
  const h = headlineFor(input([{ day: 1, target: 30, other: 10 }]));
  assert.equal(h.main, '75% of what you said stayed in Spanish.');
  assert.match(h.detail, /one session/);
});

test('no sessions, only old sessions, and an empty range each say why', () => {
  assert.equal(headlineFor(input([])).detail, 'Each session you answer shows up here.');
  const old = headlineFor({ ...input([]), skipped: 2, sessionsInLanguage: 2 });
  assert.equal(old.main, 'Nothing to show yet.');
  assert.match(old.detail, /2 sessions were recorded before Hue started measuring/);
  const empty = headlineFor({ ...input([]), range: '30', sessionsInLanguage: 4 });
  assert.equal(empty.main, 'No sessions in the last 30 days.');
});

test('a range is named in the detail', () => {
  const h = headlineFor(input([{ day: 1, target: 50, other: 50 }, { day: 2, target: 80, other: 20 }], { range: '90' }));
  assert.equal(h.detail, 'In the last 90 days, from 50% of your words in your first session to 80% in your latest.');
});

test('a synced session without its transcript still counts', () => {
  const synced = [session({ day: 1, target: 50, other: 50 }), session({ day: 2, target: 90, other: 10 })]
    .map(rec => ({ ...rec, transcription: '', feedback: { ...rec.feedback, gaps: undefined } }));
  const h = headlineFor({ ...input([]), points: progressPoints(synced, [], 'Spanish'), sessionsInLanguage: 2 });
  assert.equal(h.main, 'More of what you say stays in Spanish.');
});

test('the skipped and no-pace notes give the count and the reason', () => {
  assert.equal(skippedText(0), null);
  assert.equal(skippedText(1), 'One session is not on the chart because it was recorded before Hue started measuring how you speak. It is still in History.');
  assert.match(skippedText(3) ?? '', /^Three sessions are not on the chart because they were/);
  assert.equal(noPaceText(0), null);
  assert.match(noPaceText(2) ?? '', /^Two sessions were too short to work out a pace/);
});

test('scale tops are round and never below the values', () => {
  assert.equal(scaleMax('staying', [40, 90]), 100);
  assert.equal(scaleMax('pace', [12, 47, null]), 50);
  assert.equal(scaleMax('pace', []), 10);
  assert.equal(scaleMax('wordsBack', [0, 2]), 5);
  assert.equal(scaleMax('wordsBack', [0, 12]), 15);
});

test('one session in plain words', () => {
  assert.equal(valueSentence('staying', 72.4, 'Tagalog'), '72% of your words were in Tagalog.');
  assert.equal(valueSentence('pace', null, 'Spanish'), 'Too short to work out a pace.');
  assert.equal(valueSentence('wordsBack', 1, 'Spanish'), 'One word back by this session.');
});

test('a range starts the right number of days back', () => {
  const now = new Date(dayId(31));
  assert.equal(rangeStart('all', now), undefined);
  assert.equal(rangeStart('30', now), dayId(1));
});

test('arrow keys reach every one of 200 sessions, one at a time', () => {
  let index = 0;
  const seen = new Set([index]);
  for (let i = 0; i < 250; i += 1) {
    index = nextIndex(index, 'ArrowRight', 200) ?? index;
    seen.add(index);
  }
  assert.equal(seen.size, 200);
  assert.equal(nextIndex(199, 'ArrowRight', 200), 199);
  assert.equal(nextIndex(0, 'ArrowLeft', 200), 0);
  assert.equal(nextIndex(5, 'End', 200), 199);
  assert.equal(nextIndex(150, 'Home', 200), 0);
  assert.equal(nextIndex(195, 'PageUp', 200), 199);
  assert.equal(nextIndex(3, 'Tab', 200), null);
  assert.equal(nextIndex(0, 'ArrowRight', 0), null);
});

test('a press at any point on the plot chooses the session under it, even at 200 sessions', () => {
  assert.equal(indexAt(0, 300, 200), 0);
  assert.equal(indexAt(150, 300, 200), 100);
  assert.equal(indexAt(299.9, 300, 200), 199);
  assert.equal(indexAt(-5, 300, 200), 0);
  assert.equal(indexAt(400, 300, 200), 199);
  assert.equal(indexAt(10, 300, 0), null);
  const reached = new Set(Array.from({ length: 300 }, (_, x) => indexAt(x + 0.5, 300, 200)));
  assert.equal(reached.size, 200);
});

test('words back from a single measured session claims no comparison', () => {
  const h = headlineFor(input([
    { day: 1, noMetrics: true, lost: ['nevera'] },
    { day: 2, used: ['nevera'] },
  ], { measure: 'wordsBack' }));
  assert.equal(h.main, 'One word is back.');
  assert.doesNotMatch(h.detail, /same|start|up from|down from/i);
});
