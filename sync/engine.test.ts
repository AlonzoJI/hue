import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clearLocally, clearPendingSince, push, pull, saveLocally, syncOnce, waitingCount } from './engine';
import { fakeCloud } from './fakeCloud';
import { memoryStore } from './memoryStore';
import { planMerge } from './merge';
import { sampleRecording } from './sampleRecording';
import type { LocalWord, OwnerStore } from './types';
import { wordId } from './mapping';

const USER = '00000000-0000-0000-0000-000000000002';
const A = '2026-12-18T09:00:00.000Z';
const B = '2026-12-19T09:00:00.000Z';
const C = '2026-12-20T09:00:00.000Z';

const word = (overrides: Partial<LocalWord> = {}): LocalWord => ({
  key: wordId('Spanish', 'nevera'), language: 'Spanish', wordKey: 'nevera', word: 'nevera', meaning: 'fridge',
  firstLostAt: A, updatedAt: A, sent: true, ...overrides,
});

const sessionIds = async (store: OwnerStore) => (await store.sessions.all()).map(rec => rec.id).sort();

describe('push', () => {
  it('sends everything waiting once, and nothing again on the next push', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    await saveLocally(store, [sampleRecording(A), sampleRecording(B)], A);
    assert.equal(await waitingCount(store), 2);
    await push(store, fake.cloud, USER, false);
    assert.equal(fake.sessions.size, 2);
    assert.equal(fake.words.size, 1);
    assert.equal(fake.recalls.size, 2);
    assert.equal(await waitingCount(store), 0);
    const before = { ...fake.sent };
    await push(store, fake.cloud, USER, false);
    assert.deepEqual(fake.sent, before);
  });

  it('resends only what is still waiting after a failure, with no duplicates', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    await saveLocally(store, [sampleRecording(A)], A);
    await push(store, fake.cloud, USER, false);
    await saveLocally(store, [sampleRecording(B)], B);
    // The connection drops on the first write of the next push.
    fake.failNext(1);
    await assert.rejects(push(store, fake.cloud, USER, false));
    assert.equal(await waitingCount(store), 1);
    const sentBefore = fake.sent.sessions;
    await push(store, fake.cloud, USER, false);
    assert.equal(fake.sent.sessions - sentBefore, 1, 'only the waiting session went again');
    assert.equal(fake.sessions.size, 2);
    assert.equal(fake.recalls.size, 2);
  });

  it('retries a recall write that failed after its session went up', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    await saveLocally(store, [sampleRecording(A)], A);
    const insertRecalls = fake.cloud.insertRecalls;
    fake.cloud.insertRecalls = async () => { throw new Error('Failed to fetch'); };
    await assert.rejects(push(store, fake.cloud, USER, false));
    fake.cloud.insertRecalls = insertRecalls;
    const sessionsBefore = fake.sent.sessions;
    await push(store, fake.cloud, USER, false);
    assert.equal(fake.sent.sessions, sessionsBefore, 'the session was not sent twice');
    assert.equal(fake.recalls.size, 1);
  });

  it('sends texts only with text sync on', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    await saveLocally(store, [sampleRecording(A)], A);
    await push(store, fake.cloud, USER, false);
    assert.equal(fake.texts.size, 0);
    await push(store, fake.cloud, USER, true);
    assert.equal(fake.texts.size, 1);
  });
});

describe('merge', () => {
  it('rebuilds a session from another device without its transcript', async () => {
    const fake = fakeCloud();
    const phone = memoryStore();
    await saveLocally(phone, [sampleRecording(A)], A);
    await push(phone, fake.cloud, USER, false);

    const laptop = memoryStore();
    await pull(laptop, fake.cloud);
    const [rec] = await laptop.sessions.all();
    assert.equal(rec.id, A);
    assert.equal(rec.transcription, '');
    assert.equal(rec.feedback.gaps?.[0].meaning, 'refrigerator');
    assert.ok(rec.stripShape && rec.stripShape.lengths.length > 0);
    assert.equal(await waitingCount(laptop), 0);
  });

  it('lets the newer meaning win and combines recall histories', async () => {
    const fake = fakeCloud();
    const phone = memoryStore();
    const laptop = memoryStore();
    await saveLocally(phone, [sampleRecording(A)], A);
    await syncOnce(phone, fake.cloud, USER, false);
    await syncOnce(laptop, fake.cloud, USER, false);

    // Each device loses the word again in its own session; the laptop's meaning is newer.
    await saveLocally(phone, [sampleRecording(B)], B);
    const laptopRec = sampleRecording(C);
    laptopRec.feedback.gaps = [{ ...laptopRec.feedback.gaps![0], meaning: 'fridge, the appliance' }];
    await saveLocally(laptop, [laptopRec], C);
    await syncOnce(laptop, fake.cloud, USER, false);
    await syncOnce(phone, fake.cloud, USER, false);
    await syncOnce(laptop, fake.cloud, USER, false);

    for (const device of [phone, laptop]) {
      const [only] = await device.words.all();
      assert.equal(only.meaning, 'fridge, the appliance');
      assert.equal(only.firstLostAt, A);
      const lost = (await device.recalls.all()).filter(r => r.kind === 'lost').map(r => r.sessionId).sort();
      assert.deepEqual(lost, [A, B, C]);
      assert.deepEqual(await sessionIds(device), [A, B, C]);
    }
    assert.equal(fake.words.size, 1);
    assert.equal(fake.sessions.size, 3);
  });

  it('keeps a newer local meaning that has not gone up yet', () => {
    const plan = planMerge(
      { sessions: [], states: [], words: [word({ meaning: 'mine', updatedAt: C, sent: false })], recalls: [] },
      { sessions: [], words: [{ user_id: USER, language: 'Spanish', word_key: 'nevera', word: 'nevera', meaning: 'theirs', first_lost_at: A, updated_at: B }], recalls: [], texts: [] },
    );
    // Nothing to change here: the local word stays as it is, still waiting to go up.
    assert.deepEqual(plan.putWords, []);
    assert.deepEqual(plan.removeWordKeys, []);
  });

  it('removes a synced session missing from the cloud, and keeps one never synced', async () => {
    const fake = fakeCloud();
    const store = memoryStore();
    await saveLocally(store, [sampleRecording(A)], A);
    await syncOnce(store, fake.cloud, USER, false);
    // Deleted on another device.
    fake.sessions.clear();
    fake.recalls.clear();
    fake.words.clear();
    // Recorded here while that happened, not sent yet.
    await saveLocally(store, [sampleRecording(B)], B);
    await pull(store, fake.cloud);
    assert.deepEqual(await sessionIds(store), [B]);
    assert.equal(await waitingCount(store), 1);
    await syncOnce(store, fake.cloud, USER, false);
    assert.deepEqual([...fake.sessions.values()].map(row => row.client_id), [B]);
  });

  it('removes nothing when the pull fails', async () => {
    const fake = fakeCloud();
    const store = memoryStore();
    await saveLocally(store, [sampleRecording(A)], A);
    await syncOnce(store, fake.cloud, USER, false);
    fake.sessions.clear();
    fake.failNext(1);
    await assert.rejects(pull(store, fake.cloud));
    assert.deepEqual(await sessionIds(store), [A]);
  });
});

describe('clear', () => {
  it('also removes sessions dated after this device\'s clock', async () => {
    const fake = fakeCloud();
    const store = memoryStore();
    const later = '2031-01-01T00:00:00.000Z';
    await saveLocally(store, [sampleRecording(later)], later);
    await syncOnce(store, fake.cloud, USER, false);
    await clearLocally(store, A);
    await syncOnce(store, fake.cloud, USER, false);
    assert.equal(fake.sessions.size, 0);
    assert.deepEqual(await sessionIds(store), []);
  });

  it('deletes the cloud copy too, and waits for it before pulling again', async () => {
    const fake = fakeCloud();
    const store = memoryStore();
    await saveLocally(store, [sampleRecording(A), sampleRecording(B)], A);
    await syncOnce(store, fake.cloud, USER, false);

    await clearLocally(store, C);
    fake.failNext(1);
    await assert.rejects(syncOnce(store, fake.cloud, USER, false));
    // Nothing came back while the cloud still had the sessions.
    assert.deepEqual(await sessionIds(store), []);
    assert.equal(await clearPendingSince(store), C);

    await syncOnce(store, fake.cloud, USER, false);
    assert.equal(await clearPendingSince(store), null);
    assert.equal(fake.sessions.size, 0);
    assert.equal(fake.words.size, 0);
    assert.equal(fake.recalls.size, 0);
    assert.deepEqual(await sessionIds(store), []);
  });
});
