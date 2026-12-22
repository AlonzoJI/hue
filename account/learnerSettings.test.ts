import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSettings, readLocalSettings, touchLocalSettings, writeLocalSettings, type LearnerSettings } from './learnerSettings';

const memoryStore = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
};

const settings = (overrides: Partial<LearnerSettings> = {}): LearnerSettings => ({
  language: 'Spanish',
  stage: 'Rusty',
  background: { origin: 'home', gap: '5-15', variety: 'Guatemalan' },
  updatedAt: '2026-12-20T10:00:00.000Z',
  ...overrides,
});

test('a browser that has not finished the welcome steps has no settings', () => {
  assert.equal(readLocalSettings(memoryStore()), null);
});

test('settings written to the browser read back the same, with their time', () => {
  const store = memoryStore();
  writeLocalSettings(settings(), store);
  assert.deepEqual(readLocalSettings(store), settings());
});

test('touching the settings stamps them with the given time', () => {
  const store = memoryStore();
  writeLocalSettings(settings({ updatedAt: null }), store);
  touchLocalSettings(new Date('2026-12-22T08:00:00Z'), store);
  assert.equal(readLocalSettings(store)?.updatedAt, '2026-12-22T08:00:00.000Z');
});

test('a new device takes the account settings', () => {
  assert.deepEqual(planSettings(null, settings()), { kind: 'use-account', settings: settings() });
});

test('an account with no settings yet gets this browser\'s', () => {
  assert.deepEqual(planSettings(settings(), null), { kind: 'send-local', settings: settings() });
});

test('nothing happens when neither side has settings or both match', () => {
  assert.deepEqual(planSettings(null, null), { kind: 'nothing' });
  assert.deepEqual(planSettings(settings(), settings({ updatedAt: '2026-12-01T00:00:00Z' })), { kind: 'nothing' });
});

test('the newer copy wins', () => {
  const older = settings({ stage: 'Fragments', updatedAt: '2026-12-20T10:00:00.000Z' });
  const newer = settings({ stage: 'Rusty', updatedAt: '2026-12-21T10:00:00.000Z' });
  assert.deepEqual(planSettings(newer, older), { kind: 'send-local', settings: newer });
  assert.deepEqual(planSettings(older, newer), { kind: 'use-account', settings: newer });
});

test('undated browser settings from before this change give way to the account', () => {
  const undated = settings({ language: 'French', updatedAt: null });
  assert.deepEqual(planSettings(undated, settings()), { kind: 'use-account', settings: settings() });
});

test('a tie goes to the account', () => {
  const local = settings({ stage: 'Fragments' });
  assert.deepEqual(planSettings(local, settings()), { kind: 'use-account', settings: settings() });
});
