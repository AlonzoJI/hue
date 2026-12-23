import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIRMATIONS, MIN_SESSIONS, WINDOW, cutoffsFor } from '../../progress/cutoffs';
import { speakingLevel } from '../../progress/speakingLevel';
import { session, type SessionSpec } from '../../progress/testSessions';
import type { Recording } from '../../types';
import {
  barLabel, progressWithinLevel, shownValue, speakingLevelCopy, uncountedSessions, uncountedText,
  type SpeakingLevelCopy,
} from './speakingLevelCopy';

const cutoffs = cutoffsFor('Spanish');

// Measures built from the real cutoffs, so these tests follow them if they change.
const at = (level: 'Understanding' | 'Rusty' | 'Back'): Partial<SessionSpec> => {
  const cut = cutoffs[level];
  // other words so that staying is exactly the cutoff percent of a round total
  const target = Math.max(cut.words, cut.staying);
  const other = Math.floor((target * (100 - cut.staying)) / cut.staying);
  return { target, other, pace: cut.pace };
};
const LOW: Partial<SessionSpec> = { target: 2, other: 8, pace: 2 };
const AT = { Fragments: LOW, Understanding: at('Understanding'), Rusty: at('Rusty'), Back: at('Back') };
type Name = keyof typeof AT;

const run = (levels: Name[], language = 'Spanish', startDay = 1) =>
  levels.map((level, i) => session({ day: startDay + i, language, ...AT[level] }));

const NOW = new Date(Date.UTC(2026, 11, 28, 12));
const copyOf = (sessions: Recording[], language = 'Spanish') => {
  const copy = speakingLevelCopy(sessions, language, NOW);
  assert.ok(copy);
  return copy;
};
const allText = (copy: SpeakingLevelCopy) =>
  [copy.heading.main, copy.heading.detail, copy.bar?.label ?? '', copy.pending ?? '', ...copy.lines, copy.basisTitle ?? '',
    ...copy.basis.flatMap(row => [row.day, row.topic, row.numbers]), ...copy.how].join('\n');

test('the helper sessions land on the level they are named for', () => {
  for (const level of ['Fragments', 'Understanding', 'Rusty', 'Back'] as const) {
    const estimate = speakingLevel(run([level, level, level]), 'Spanish');
    assert.equal(estimate.status === 'estimated' && estimate.level, level);
  }
});

test('no language means no sessions at all, and the section shows nothing', () => {
  assert.equal(speakingLevelCopy([], ''), null);
});

test('before three sessions it says how many are left and that only on-topic measured ones count', () => {
  const none = copyOf([session({ day: 1, noMetrics: true })]);
  assert.equal(none.heading.main, 'No speaking level yet.');
  assert.equal(none.heading.detail, 'It shows up after three sessions in Spanish.');
  assert.equal(none.bar, null);
  assert.deepEqual(none.basis, []);
  assert.equal(none.lines[0], 'Only sessions that stayed on the question and were measured count toward it. None of yours count yet.');
  assert.equal(none.lines[1], 'One of your Spanish sessions doesn\'t count: it was recorded before Hue started measuring speaking.');

  const one = copyOf(run(['Rusty']));
  assert.equal(one.heading.detail, 'It shows up after two more sessions in Spanish.');
  assert.match(one.lines[0], /One of yours counts so far\.$/);
  assert.equal(one.lines.length, 1);

  const two = copyOf(run(['Rusty', 'Rusty']));
  assert.equal(two.heading.detail, 'It shows up after one more session in Spanish.');
  assert.match(two.lines[0], /Two of yours count so far\.$/);
  assert.equal(MIN_SESSIONS, 3, 'the words above assume three; update them if this changes');
});

test('sessions that did not count are named by reason', () => {
  const sessions = [
    session({ day: 1, ...AT.Rusty, onTopic: false }),
    session({ day: 2, ...AT.Rusty, onTopic: false }),
    session({ day: 3, noMetrics: true }),
    session({ day: 4, ...AT.Rusty, pace: null }),
    session({ day: 5, language: 'Japanese', noMetrics: true }),
  ];
  assert.deepEqual(uncountedSessions(sessions, 'Spanish'), { offTopic: 2, tooShort: 1, beforeMeasuring: 1 });
  assert.equal(
    uncountedText(uncountedSessions(sessions, 'Spanish'), 'Spanish'),
    'Four of your Spanish sessions don\'t count: two went off the question, one was too short to measure and one was recorded before Hue started measuring speaking.',
  );
  assert.equal(uncountedText({ offTopic: 3, tooShort: 0, beforeMeasuring: 0 }, 'Spanish'), 'Three of your Spanish sessions don\'t count: they all went off the question.');
  assert.equal(uncountedText({ offTopic: 0, tooShort: 0, beforeMeasuring: 0 }, 'Spanish'), null);
});

test('at Fragments it names every shortfall with the real cutoffs and medians', () => {
  const copy = copyOf(run(['Fragments', 'Fragments', 'Fragments']));
  const u = cutoffs.Understanding;
  assert.equal(copy.heading.main, 'You speak at Fragments.');
  assert.equal(copy.heading.detail, 'Based on your 3 sessions in Spanish so far.');
  assert.equal(copy.pending, null);
  assert.deepEqual(copy.lines, [
    `To reach Understanding, your typical session needs at least ${u.staying}% of your words in Spanish (now 20%), `
    + `at least ${u.words} Spanish words in an answer (now 2) and at least ${u.pace} Spanish words a minute (now 2).`,
  ]);
  assert.equal(copy.basis.length, 3);
  assert.equal(copy.basisTitle, 'The 3 sessions behind it');
});

test('one measure short says so in the heading, and what is already there', () => {
  const nearlyRusty = { ...AT.Rusty, pace: cutoffs.Rusty.pace - 10 };
  const sessions = [1, 2, 3].map(day => session({ day, ...nearlyRusty }));
  const copy = copyOf(sessions);
  assert.equal(copy.heading.main, 'You speak at Understanding, one measure short of Rusty.');
  assert.deepEqual(copy.lines, [
    `To reach Rusty, your typical session needs at least ${cutoffs.Rusty.pace} Spanish words a minute (now ${cutoffs.Rusty.pace - 10}).`,
    'How much stays in Spanish and how many words you say are already there.',
  ]);
});

test('at Back there is no next level, said plainly', () => {
  const copy = copyOf(run(['Back', 'Back', 'Back']));
  assert.equal(copy.heading.main, 'You speak at Back.');
  assert.deepEqual(copy.lines, ['Back is the last level Hue measures, so there is no next one to reach.']);
  assert.ok(copy.bar!.segments.every(segment => segment.fill === 1));
  assert.equal(copy.bar!.label, 'Speaking level: Back, the last of four. Fragments, Understanding and Rusty are behind you.');
});

test('the basis is the last five counted sessions, newest first, each with its three numbers', () => {
  const sessions = [...run(['Rusty', 'Rusty', 'Rusty', 'Rusty', 'Rusty', 'Rusty', 'Rusty']), session({ day: 20, ...AT.Rusty, onTopic: false })];
  const copy = copyOf(sessions);
  assert.equal(copy.heading.detail, `Based on your last ${WINDOW} sessions in Spanish.`);
  assert.equal(copy.basis.length, WINDOW);
  assert.deepEqual(copy.basis.map(row => row.day), ['Dec 7', 'Dec 6', 'Dec 5', 'Dec 4', 'Dec 3']);
  const r = AT.Rusty;
  assert.equal(copy.basis[0].numbers, `${Math.round((r.target! / (r.target! + r.other!)) * 100)}% in Spanish, ${r.target} Spanish words, ${r.pace} words a minute`);
  assert.equal(copy.basis[0].topic, 'Food');
  // The off-topic one is explained in the panel.
  assert.equal(copy.how.at(-1), 'One of your Spanish sessions doesn\'t count: it went off the question.');
});

test('a change waiting for confirmation is said honestly, up and down', () => {
  const up = [...run(['Understanding', 'Understanding', 'Understanding']), ...run(['Rusty', 'Rusty', 'Rusty'], 'Spanish', 4)];
  const upEstimate = speakingLevel(up, 'Spanish');
  assert.ok(upEstimate.status === 'estimated' && upEstimate.level === 'Understanding' && upEstimate.pointsTo === 'Rusty');
  const upCopy = copyOf(up);
  assert.equal(upCopy.heading.main, 'You speak at Understanding.');
  assert.equal(
    upCopy.pending,
    'With your latest session, your typical numbers point to Rusty, above Understanding. '
    + 'Hue changes the level only when two sessions in a row point the same way, so it stays at Understanding for now. '
    + 'If your next session still points to Rusty or higher, the level moves up.',
  );
  assert.deepEqual(upCopy.lines, []);
  assert.equal(upCopy.bar!.segments[1].fill, 1);

  // And it is true: one more like it moves the level.
  const confirmed = speakingLevel([...up, session({ day: 7, ...AT.Rusty })], 'Spanish');
  assert.equal(confirmed.status === 'estimated' && confirmed.level, 'Rusty');

  const down = [...run(['Rusty', 'Rusty', 'Rusty', 'Rusty', 'Rusty']), ...run(['Understanding', 'Understanding', 'Understanding'], 'Spanish', 6)];
  const downCopy = copyOf(down);
  assert.equal(downCopy.heading.main, 'You speak at Rusty.');
  assert.match(downCopy.pending!, /point to Understanding, below Rusty\./);
  assert.match(downCopy.pending!, /If your next session still points to Understanding or lower, the level moves down\.$/);
  const fell = speakingLevel([...down, session({ day: 9, ...AT.Understanding })], 'Spanish');
  assert.equal(fell.status === 'estimated' && fell.level, 'Understanding');
  assert.equal(CONFIRMATIONS, 2, 'the word "two" above assumes two; update it if this changes');
});

test('the bar fills by the measure furthest behind', () => {
  const u = cutoffs.Understanding;
  const half = { staying: u.staying / 2, words: u.words, pace: u.pace };
  assert.equal(progressWithinLevel('Fragments', half, 'Spanish'), 0.5);
  assert.equal(progressWithinLevel('Back', { staying: 0, words: 0, pace: 0 }, 'Spanish'), 1);
  const r = cutoffs.Rusty;
  assert.equal(progressWithinLevel('Understanding', { staying: r.staying, words: r.words, pace: u.pace }, 'Spanish'), 0);
  assert.equal(barLabel('Rusty', 0), 'Speaking level: Rusty, three of four. Fragments and Understanding are behind you. You have not started from Rusty toward Back yet, going by the measure furthest behind.');
  assert.equal(barLabel('Understanding', 1), 'Speaking level: Understanding, two of four. Fragments is behind you. Your typical numbers already meet Rusty.');
  assert.equal(
    barLabel('Understanding', 0.4),
    'Speaking level: Understanding, two of four. Fragments is behind you. You are about 40 percent of the way from Understanding to Rusty, going by the measure furthest behind.',
  );
});

test('a median that rounds up to the cutoff keeps a decimal', () => {
  assert.equal(shownValue(79.96, 80), '79.9');
  assert.equal(shownValue(72.4, 80), '72');
  assert.equal(shownValue(80.4), '80');
});

test('how it works quotes the real rules and cutoffs', () => {
  const how = copyOf(run(['Rusty', 'Rusty', 'Rusty'])).how;
  const text = how.join(' ');
  assert.match(text, new RegExp(`your last ${WINDOW} sessions that stayed on the question and were measured`));
  assert.match(text, /There is no level until you have three of those sessions\./);
  assert.match(text, /only changes when two sessions in a row point the same way/);
  for (const level of ['Understanding', 'Rusty', 'Back'] as const) {
    const c = cutoffs[level];
    assert.ok(text.includes(`${level} starts at ${c.staying}% in Spanish, ${c.words} words in an answer and ${c.pace} words a minute`), level);
  }
  assert.match(text, /separate from the stage you chose, and it does not use your skill scores/);
  assert.match(text, /Languages count words differently, so this is an estimate\. It is not a certified level\./);
});

test('each language is worked out on its own', () => {
  const sessions = [...run(['Back', 'Back', 'Back'], 'Japanese'), ...run(['Fragments'], 'Spanish', 10)];
  assert.equal(copyOf(sessions, 'Japanese').heading.main, 'You speak at Back.');
  assert.equal(copyOf(sessions, 'Spanish').heading.main, 'No speaking level yet.');
  assert.match(copyOf(sessions, 'Japanese').how.join(' '), /how much of what you said was in Japanese/);
});

test('skill scores never change a word', () => {
  const low = run(['Rusty', 'Rusty', 'Rusty']).map(rec => ({ ...rec, feedback: { ...rec.feedback, overallScore: 10 } }));
  const high = run(['Rusty', 'Rusty', 'Rusty']).map(rec => ({ ...rec, feedback: { ...rec.feedback, overallScore: 99 } }));
  assert.deepEqual(copyOf(low), copyOf(high));
});

test('no em dashes, exclamation marks or celebration anywhere', () => {
  const cases = [
    [], run(['Rusty']), run(['Fragments', 'Fragments', 'Fragments']), run(['Back', 'Back', 'Back']),
    [...run(['Understanding', 'Understanding', 'Understanding']), ...run(['Rusty', 'Rusty', 'Rusty'], 'Spanish', 4)],
  ];
  for (const sessions of cases) {
    const text = allText(copyOf(sessions));
    assert.doesNotMatch(text, /[—!]|congrat|well done|great|amazing|unlock|streak|score points/i, text);
  }
});
