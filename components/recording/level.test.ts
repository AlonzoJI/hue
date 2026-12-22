import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barLayout, formatClock, levelFromRms, NOISE_FLOOR_DB } from './level';

const rmsAt = (db: number) => 10 ** (db / 20);

test('silence and room hiss leave the bars flat', () => {
  assert.equal(levelFromRms(0), 0);
  assert.equal(levelFromRms(Number.NaN), 0);
  assert.equal(levelFromRms(rmsAt(-70)), 0);
  assert.equal(levelFromRms(rmsAt(NOISE_FLOOR_DB)), 0);
  assert.ok(levelFromRms(rmsAt(NOISE_FLOOR_DB + 4)) < 0.1);
});

test('speech fills the bars and loud sound tops out at 1', () => {
  const speech = levelFromRms(rmsAt(-24));
  assert.ok(speech > 0.4 && speech < 1, `speech level ${speech}`);
  assert.equal(levelFromRms(rmsAt(-6)), 1);
  assert.equal(levelFromRms(1), 1);
});

test('louder is never lower', () => {
  let last = 0;
  for (let db = -60; db <= 0; db += 1) {
    const level = levelFromRms(rmsAt(db));
    assert.ok(level >= last);
    last = level;
  }
});

test('the clock reads m:ss', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(7.9), '0:07');
  assert.equal(formatClock(42), '0:42');
  assert.equal(formatClock(750), '12:30');
  assert.equal(formatClock(-3), '0:00');
});

test('bars fill the width', () => {
  const { count, barWidth } = barLayout(360, 5, 9.5);
  assert.equal(count, 38);
  assert.ok(Math.abs(count * barWidth + (count - 1) * 5 - 360) < 1e-9);
  assert.equal(barLayout(10, 5, 9.5).count, 8);
});
