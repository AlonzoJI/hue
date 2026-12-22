import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, DEVICE_SETTING_KEYS, exportFileName, fetchAllRows, readDeviceSettings, validateRows } from './exportData';

const storageWith = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null });

test('the file is named by the local date', () => {
  assert.equal(exportFileName(new Date(2026, 0, 5, 23, 30)), 'hue-data-2026-01-05.json');
});

test('device settings include only the learner keys, never tokens', () => {
  const storage = storageWith({
    'hue-username': 'Ana',
    'hue-language': 'Spanish',
    'hue-proficiency': 'Rusty',
    'hue-background': JSON.stringify({ origin: 'family', gap: 'years', variety: 'Mexican' }),
    'hue-settings-at': '2026-12-22T10:00:00.000Z',
    'sb-127-auth-token': '{"access_token":"secret-token"}',
    'hue-text-sync:abc': 'on',
  });
  const settings = readDeviceSettings(storage);
  assert.deepEqual(Object.keys(settings).sort(), [...DEVICE_SETTING_KEYS].sort());
  assert.deepEqual(settings['hue-background'], { origin: 'family', gap: 'years', variety: 'Mexican' });
  assert.ok(!JSON.stringify(settings).includes('secret-token'));
});

test('signed out, the export holds this device only', async () => {
  const data = await buildExport({ sessions: [], storage: storageWith({ 'hue-language': 'Spanish' }), now: new Date('2026-12-22T10:00:00Z') });
  assert.equal(data.account, null);
  assert.equal(data.exportedAt, '2026-12-22T10:00:00.000Z');
  assert.deepEqual(data.device.settings, { 'hue-language': 'Spanish' });
});

test('rows are read a page at a time until a short page', async () => {
  const all = Array.from({ length: 7 }, (_, index) => ({ index }));
  const asked: [number, number][] = [];
  const rows = await fetchAllRows(async (from, to) => {
    asked.push([from, to]);
    return { data: all.slice(from, to + 1), error: null };
  }, 3);
  assert.deepEqual(rows, all);
  assert.deepEqual(asked, [[0, 2], [3, 5], [6, 8]]);
});

test('a page error stops the read', async () => {
  await assert.rejects(fetchAllRows(async () => ({ data: null, error: new Error('offline') })), /offline/);
});

test('rows with the wrong shape or another account are left out and counted', () => {
  const good = {
    user_id: 'me', language: 'Spanish', word_key: 'abuela', session_client_id: 's1', kind: 'lost', at: '2026-12-22T10:00:00Z',
  };
  const { valid, skipped } = validateRows('word_recalls', [good, { ...good, kind: 'forgot' }, { ...good, user_id: 'someone-else' }, 'nonsense'], 'me');
  assert.deepEqual(valid, [good]);
  assert.equal(skipped, 3);
});
