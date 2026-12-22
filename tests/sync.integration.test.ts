// Sync against the local Supabase with real accounts. Each "device" is an in-memory store.
// Needs the local stack: npm run db:start, then npm run test:integration.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { adminClient, createAccount, deleteAccount, type TestAccount } from './helpers/localSupabase';
import { supabaseCloud } from '../sync/cloud';
import { memoryStore } from '../sync/memoryStore';
import { clearLocally, push, pull, saveLocally, syncOnce, waitingCount } from '../sync/engine';
import { sampleRecording } from '../sync/sampleRecording';
import type { Cloud } from '../sync/types';

let a: TestAccount;
let b: TestAccount;

const A1 = '2026-12-18T09:00:00.000Z';
const A2 = '2026-12-19T09:00:00.000Z';
const A3 = '2026-12-20T09:00:00.000Z';

const rows = async (table: string, userId: string) => {
  const { data, error } = await adminClient().from(table).select('*').eq('user_id', userId);
  assert.equal(error, null);
  return data ?? [];
};

const wipe = async (userId: string) => {
  const admin = adminClient();
  await admin.from('word_recalls').delete().eq('user_id', userId);
  await admin.from('words').delete().eq('user_id', userId);
  await admin.from('sessions').delete().eq('user_id', userId);
};

before(async () => {
  a = await createAccount('sync-a');
  b = await createAccount('sync-b');
});

after(async () => {
  await deleteAccount(a);
  await deleteAccount(b);
});

describe('two devices on one account', () => {
  before(() => wipe(a.id));

  it('upload the same session and word and end with one row each', async () => {
    const cloud = supabaseCloud(a.client, a.id);
    const phone = memoryStore();
    const laptop = memoryStore();
    await saveLocally(phone, [sampleRecording(A1)]);
    await saveLocally(laptop, [sampleRecording(A1)]);
    await syncOnce(phone, cloud, a.id, false);
    await syncOnce(laptop, cloud, a.id, false);
    assert.equal((await rows('sessions', a.id)).length, 1);
    assert.equal((await rows('words', a.id)).length, 1);
    assert.equal((await rows('word_recalls', a.id)).length, 1);
    assert.equal((await laptop.sessions.all()).length, 1);
  });

  it('combine recall histories and keep the newer meaning when both change a word', async () => {
    const cloud = supabaseCloud(a.client, a.id);
    const phone = memoryStore();
    const laptop = memoryStore();
    await syncOnce(phone, cloud, a.id, false);
    await syncOnce(laptop, cloud, a.id, false);

    // Change times after the first sync, which stamped the word with the real clock.
    await saveLocally(phone, [sampleRecording(A2)], '2030-01-01T10:00:00.000Z');
    const laptopRec = sampleRecording(A3);
    laptopRec.feedback.gaps = [{ ...laptopRec.feedback.gaps![0], meaning: 'fridge' }];
    await saveLocally(laptop, [laptopRec], '2030-01-02T10:00:00.000Z');
    // The newer change arrives first; the older one must not overwrite it.
    await syncOnce(laptop, cloud, a.id, false);
    await syncOnce(phone, cloud, a.id, false);
    await syncOnce(laptop, cloud, a.id, false);

    const [word] = await rows('words', a.id);
    assert.equal(word.meaning, 'fridge');
    assert.equal(new Date(word.first_lost_at).toISOString(), A1);
    const lost = (await rows('word_recalls', a.id)).filter(r => r.kind === 'lost').map(r => r.session_client_id).sort();
    assert.deepEqual(lost, [A1, A2, A3]);
    for (const device of [phone, laptop]) {
      assert.deepEqual((await device.recalls.all()).filter(r => r.kind === 'lost').map(r => r.sessionId).sort(), [A1, A2, A3]);
      assert.equal((await device.words.all())[0].meaning, 'fridge');
      assert.equal((await device.sessions.all()).length, 3);
    }
  });
});

describe('a failed push', () => {
  before(() => wipe(a.id));

  it('is retried with no duplicate rows', async () => {
    const real = supabaseCloud(a.client, a.id);
    // Offline after the sessions went up: the words and recalls fail.
    const flaky: Cloud = { ...real, upsertWords: async () => { throw new Error('Failed to fetch'); } };
    const store = memoryStore();
    await saveLocally(store, [sampleRecording(A1), sampleRecording(A2)]);
    await assert.rejects(syncOnce(store, flaky, a.id, false));
    assert.equal((await rows('sessions', a.id)).length, 2);
    assert.equal((await rows('words', a.id)).length, 0);

    await syncOnce(store, real, a.id, false);
    await syncOnce(store, real, a.id, false);
    assert.equal((await rows('sessions', a.id)).length, 2);
    assert.equal((await rows('words', a.id)).length, 1);
    assert.equal((await rows('word_recalls', a.id)).length, 2);
    assert.equal(await waitingCount(store), 0);
  });
});

describe('two accounts', () => {
  before(async () => { await wipe(a.id); await wipe(b.id); });

  it("keep A's synced data out of B's pull", async () => {
    const storeA = memoryStore();
    await saveLocally(storeA, [sampleRecording(A1)]);
    await syncOnce(storeA, supabaseCloud(a.client, a.id), a.id, false);

    const storeB = memoryStore();
    await syncOnce(storeB, supabaseCloud(b.client, b.id), b.id, false);
    assert.equal((await storeB.sessions.all()).length, 0);
    assert.equal((await storeB.words.all()).length, 0);
    // Even asking for A's rows by id returns nothing.
    const { data } = await b.client.from('sessions').select('client_id').eq('user_id', a.id);
    assert.deepEqual(data, []);
  });

  it("refuse B writing rows under A's id", async () => {
    const store = memoryStore();
    await saveLocally(store, [sampleRecording(A2)]);
    await assert.rejects(push(store, supabaseCloud(b.client, a.id), a.id, false));
    assert.equal((await rows('sessions', a.id)).filter(r => r.client_id === A2).length, 0);
  });

  it('leave signed-out sessions alone when the account syncs', async () => {
    const signedOut = memoryStore();
    await saveLocally(signedOut, [sampleRecording(A3)]);
    const account = memoryStore();
    await syncOnce(account, supabaseCloud(b.client, b.id), b.id, false);
    assert.equal((await rows('sessions', b.id)).length, 0);
    assert.equal((await signedOut.sessions.all()).length, 1);
  });
});

describe('texts', () => {
  before(() => wipe(a.id));

  it('go up only while the setting is on, and come back down with the session', async () => {
    const cloud = supabaseCloud(a.client, a.id);
    const store = memoryStore();
    await saveLocally(store, [sampleRecording(A1)]);
    await syncOnce(store, cloud, a.id, false);
    assert.equal((await rows('session_texts', a.id)).length, 0);

    // With the setting off, the database refuses texts even if a device tries.
    await assert.rejects(syncOnce(store, cloud, a.id, true));

    const profile = await a.client.from('profiles').upsert({ user_id: a.id, sync_text: true });
    assert.equal(profile.error, null);
    await syncOnce(store, cloud, a.id, true);
    assert.equal((await rows('session_texts', a.id)).length, 1);

    const other = memoryStore();
    await pull(other, cloud);
    const [rec] = await other.sessions.all();
    assert.equal(rec.transcription, sampleRecording(A1).transcription);

    await a.client.from('profiles').update({ sync_text: false }).eq('user_id', a.id);
  });
});

describe('clearing history', () => {
  before(() => wipe(a.id));

  it('removes the account copy and nothing comes back', async () => {
    const cloud = supabaseCloud(a.client, a.id);
    const store = memoryStore();
    await saveLocally(store, [sampleRecording(A1), sampleRecording(A2)]);
    await syncOnce(store, cloud, a.id, false);
    await clearLocally(store);
    await syncOnce(store, cloud, a.id, false);
    assert.equal((await rows('sessions', a.id)).length, 0);
    assert.equal((await rows('words', a.id)).length, 0);
    assert.equal((await rows('word_recalls', a.id)).length, 0);
    assert.equal((await store.sessions.all()).length, 0);
  });
});

describe('pulling a large account', () => {
  before(() => wipe(a.id));

  it('reads every page', async () => {
    const total = 1205;
    const words = Array.from({ length: total }, (_, i) => ({
      user_id: a.id, language: 'Spanish', word_key: `palabra${i}`, word: `palabra${i}`, meaning: 'a word',
      first_lost_at: A1, updated_at: A1,
    }));
    const { error } = await adminClient().from('words').insert(words);
    assert.equal(error, null);
    const snapshot = await supabaseCloud(a.client, a.id).pullAll();
    assert.equal(snapshot.words.length, total);
    assert.equal(new Set(snapshot.words.map(w => w.word_key)).size, total);
  });
});
