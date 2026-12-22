// Fixes from the day-5 sync review. Each test is one finding.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearLocally, heldBackCount, push, pull, saveLocally, syncOnce, textsOnlyHereCount, waitingCount,
} from './engine';
import { fakeCloud } from './fakeCloud';
import { clip, wordsFromRecording } from './mapping';
import { memoryStore } from './memoryStore';
import { sampleRecording } from './sampleRecording';
import type { WordRow } from './types';

const USER = '00000000-0000-0000-0000-000000000003';
const DAY1 = '2026-12-18T09:00:00.000Z';
const DAY2 = '2026-12-19T09:00:00.000Z';
const DAY3 = '2026-12-20T09:00:00.000Z';

describe('cutting text to the database limits', () => {
  it('never splits an emoji in two', () => {
    const meaning = `${'x'.repeat(79)}😀`;
    assert.equal(clip(meaning, 80), meaning);
    assert.equal(clip(`${'x'.repeat(80)}😀`, 80), 'x'.repeat(80));
    const rec = sampleRecording(DAY1, {});
    rec.feedback.gaps = [{ said: 'the fridge', word: 'nevera', meaning: `${'y'.repeat(79)}😀😀`, example: 'la nevera' }];
    const [word] = wordsFromRecording(rec, DAY1);
    assert.equal(Array.from(word.meaning).length, 80);
    assert.ok(!/[\uD800-\uDBFF]$/.test(word.meaning), 'no half emoji at the end');
  });
});

describe('one row the database refuses', () => {
  it('is set aside and shown, and everything else still syncs both ways', async () => {
    const store = memoryStore();
    const remote = fakeCloud();
    const bad = sampleRecording(DAY1);
    bad.feedback.gaps = [{ said: 'the ice', word: 'hielo', meaning: 'BAD', example: 'el hielo' }];
    await saveLocally(store, [bad, sampleRecording(DAY2)], DAY2);
    remote.refuseWhen((table, row) => table === 'words' && (row as WordRow).meaning === 'BAD');

    await syncOnce(store, remote.cloud, USER, false);

    assert.equal(remote.sessions.size, 2, 'both sessions reached the cloud');
    assert.equal(await heldBackCount(store), 1, 'the refused word is counted so a notice can show');
    const word = (await store.words.all()).find(w => w.meaning === 'BAD');
    assert.equal(word?.rejected, true);
    // The next sync does not send the refused row again or fail on it.
    remote.sent.words = 0;
    await syncOnce(store, remote.cloud, USER, false);
    assert.equal(remote.sent.words, 0);
  });
});

describe('what sign-out would lose', () => {
  it('counts a session whose word events never reached the cloud', async () => {
    const store = memoryStore();
    const remote = fakeCloud();
    await saveLocally(store, [sampleRecording(DAY1)]);
    await remote.cloud.upsertSessions([]);
    // Sessions go up, then the connection drops before the words and events.
    let calls = 0;
    const flaky = { ...remote.cloud, upsertWords: async (rows: WordRow[]) => {
      calls += 1;
      throw new Error('Failed to fetch');
      return remote.cloud.upsertWords(rows);
    } };
    await assert.rejects(push(store, flaky, USER, false));
    assert.equal(calls, 1);
    assert.equal(await waitingCount(store), 1, 'the session still has unsent word history');
  });

  it('counts transcripts that exist only on this device', async () => {
    const store = memoryStore();
    const remote = fakeCloud();
    await saveLocally(store, [sampleRecording(DAY1), sampleRecording(DAY2, { transcription: '' })]);
    await syncOnce(store, remote.cloud, USER, false);
    assert.equal(await waitingCount(store), 0);
    assert.equal(await textsOnlyHereCount(store), 1, 'text sync is off, so the transcript is only here');
    await syncOnce(store, remote.cloud, USER, true);
    assert.equal(await textsOnlyHereCount(store), 0, 'once synced, nothing is only here');
  });
});

describe('clearing history', () => {
  it('keeps a word and its history that a later session on another device still needs', async () => {
    const remote = fakeCloud();
    const phone = memoryStore();
    const laptop = memoryStore();
    await saveLocally(phone, [sampleRecording(DAY1)], DAY1);
    await syncOnce(phone, remote.cloud, USER, false);
    await syncOnce(laptop, remote.cloud, USER, false);

    // The phone clears while offline, at DAY2. The laptop then records a session at DAY3 that loses the same word.
    await clearLocally(phone, DAY2);
    await saveLocally(laptop, [sampleRecording(DAY3)], DAY1);
    await syncOnce(laptop, remote.cloud, USER, false);
    await syncOnce(phone, remote.cloud, USER, false);

    assert.deepEqual([...remote.sessions.values()].map(row => row.client_id), [DAY3]);
    assert.equal(remote.words.size, 1, 'the word the later session lost is still there');
    assert.deepEqual([...remote.recalls.values()].map(row => row.session_client_id), [DAY3]);
  });
});

describe('text sync turned off and on elsewhere', () => {
  it('sends a transcript again when the cloud no longer has it', async () => {
    const remote = fakeCloud();
    const laptop = memoryStore();
    await saveLocally(laptop, [sampleRecording(DAY1)]);
    await syncOnce(laptop, remote.cloud, USER, true);
    assert.equal(remote.texts.size, 1);

    // Another device turns text sync off (the database deletes texts) and on again.
    remote.texts.clear();
    await pull(laptop, remote.cloud);
    await syncOnce(laptop, remote.cloud, USER, true);
    assert.equal(remote.texts.size, 1, 'the laptop sent its transcript again');
  });
});
