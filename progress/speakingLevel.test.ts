import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CUTOFFS, cutoffsFor } from './cutoffs';
import { levelFor, median, speakingLevel } from './speakingLevel';
import { session, type SessionSpec } from './testSessions';

// Measures that sit exactly on each level's cutoffs.
const AT = {
  Fragments: { target: 20, other: 20, pace: 20 },
  Understanding: { target: 30, other: 20, pace: 25 }, // 60%, 30 words, 25 a minute
  Rusty: { target: 80, other: 20, pace: 50 }, // 80%, 80 words, 50 a minute
  Back: { target: 100, other: 5, pace: 90 }, // 95.2%, 100 words, 90 a minute
} satisfies Record<string, Partial<SessionSpec>>;

const run = (levels: (keyof typeof AT)[], extra: Partial<SessionSpec> = {}) =>
  levels.map((level, i) => session({ day: i + 1, ...AT[level], ...extra }));

const estimate = (levels: (keyof typeof AT)[]) => {
  const result = speakingLevel(run(levels), 'Spanish');
  assert.equal(result.status, 'estimated');
  return result;
};

test('the cutoffs are the agreed ones', () => {
  assert.deepEqual(DEFAULT_CUTOFFS, {
    Understanding: { staying: 60, words: 25, pace: 25 },
    Rusty: { staying: 80, words: 60, pace: 50 },
    Back: { staying: 95, words: 100, pace: 90 },
  });
  assert.equal(cutoffsFor('Japanese'), DEFAULT_CUTOFFS);
});

test('no level before three sessions, and it says how many are left', () => {
  assert.deepEqual(speakingLevel(run(['Rusty', 'Rusty']), 'Spanish'), { status: 'too-few', language: 'Spanish', counted: 2, remaining: 1 });
  assert.deepEqual(speakingLevel([], 'Spanish'), { status: 'too-few', language: 'Spanish', counted: 0, remaining: 3 });
});

test('off-topic sessions, sessions without metrics and ones too short for a pace do not count', () => {
  const sessions = [
    ...run(['Rusty', 'Rusty']),
    session({ day: 10, ...AT.Rusty, onTopic: false }),
    session({ day: 11, noMetrics: true }),
    session({ day: 12, ...AT.Rusty, pace: null }),
    session({ day: 13, ...AT.Rusty, target: 0, other: 0 }),
  ];
  assert.equal(speakingLevel(sessions, 'Spanish').status, 'too-few');
});

test('each level is met exactly at its cutoffs', () => {
  assert.equal(estimate(['Understanding', 'Understanding', 'Understanding']).level, 'Understanding');
  assert.equal(estimate(['Rusty', 'Rusty', 'Rusty']).level, 'Rusty');
  assert.equal(estimate(['Back', 'Back', 'Back']).level, 'Back');
  assert.equal(estimate(['Fragments', 'Fragments', 'Fragments']).level, 'Fragments');
});

test('every cutoff must be met: fast but mostly English is not Rusty', () => {
  const medians = { staying: 50, words: 120, pace: 100 };
  assert.equal(levelFor(medians, DEFAULT_CUTOFFS), 'Fragments');
});

test('the level uses the median of the last five', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  const result = estimate(['Fragments', 'Fragments', 'Rusty', 'Rusty', 'Rusty', 'Rusty', 'Rusty']);
  assert.equal(result.basis.length, 5);
  assert.equal(result.medians.pace, 50);
  assert.equal(result.level, 'Rusty');
});

test('one session pointing higher does not move the level; two in a row do', () => {
  // The median of the last five reaches Rusty once three of them are Rusty: at the sixth session.
  const one = estimate(['Understanding', 'Understanding', 'Understanding', 'Rusty', 'Rusty', 'Rusty']);
  assert.equal(one.pointsTo, 'Rusty');
  assert.equal(one.level, 'Understanding');
  const two = estimate(['Understanding', 'Understanding', 'Understanding', 'Rusty', 'Rusty', 'Rusty', 'Rusty']);
  assert.equal(two.level, 'Rusty');
});

test('a drop also needs two sessions in a row', () => {
  const one = estimate(['Rusty', 'Rusty', 'Rusty', 'Fragments', 'Fragments', 'Fragments']);
  assert.equal(one.pointsTo, 'Fragments');
  assert.equal(one.level, 'Rusty');
  const two = estimate(['Rusty', 'Rusty', 'Rusty', 'Fragments', 'Fragments', 'Fragments', 'Fragments']);
  assert.equal(two.level, 'Fragments');
});

test('it never jumps past a level the sessions do not both support', () => {
  // The sixth session points to Rusty and the seventh to Back. Both support a rise, and they agree
  // on Rusty, so the level moves to Rusty, not straight to Back.
  const result = estimate(['Understanding', 'Understanding', 'Understanding', 'Rusty', 'Back', 'Back', 'Back']);
  assert.equal(result.pointsTo, 'Back');
  assert.equal(result.level, 'Rusty');
});

test('the skill scores never move the level', () => {
  const pick = (overall: number) => {
    const result = speakingLevel(run(['Understanding', 'Rusty', 'Rusty', 'Back'], { overall }), 'Spanish');
    assert.equal(result.status, 'estimated');
    return { level: result.level, medians: result.medians, next: result.next };
  };
  assert.deepEqual(pick(12), pick(98));
});

test('it says what would move it to the next level, measure by measure', () => {
  const result = estimate(['Understanding', 'Understanding', 'Understanding']);
  assert.deepEqual(result.next, {
    level: 'Rusty',
    cutoff: DEFAULT_CUTOFFS.Rusty,
    short: [
      { measure: 'staying', have: 60, need: 80 },
      { measure: 'words', have: 30, need: 60 },
      { measure: 'pace', have: 25, need: 50 },
    ],
  });
  assert.equal(estimate(['Back', 'Back', 'Back']).next, null);
});

test('each language has its own level', () => {
  const sessions = [...run(['Rusty', 'Rusty', 'Rusty']), ...[20, 21].map(day => session({ day, language: 'Tagalog', ...AT.Back }))];
  assert.equal(speakingLevel(sessions, 'Spanish').status, 'estimated');
  assert.deepEqual(speakingLevel(sessions, 'Tagalog'), { status: 'too-few', language: 'Tagalog', counted: 2, remaining: 1 });
});
