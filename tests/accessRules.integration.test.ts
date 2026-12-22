// Two real accounts signed in through the API, the way two browsers would be.
// Needs the local Supabase: npm run db:start, then npm run test:integration.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { anonClient, createAccount, deleteAccount, type TestAccount } from './helpers/localSupabase';

let a: TestAccount;
let b: TestAccount;
const sessionId = '2026-12-22T09:30:00.000Z';

const sessionRow = (userId: string, clientId = sessionId) => ({
  user_id: userId,
  client_id: clientId,
  recorded_at: clientId,
  language: 'Spanish',
  stage: 'Rusty',
  overall_score: 64,
  grammar_score: 60,
  pronunciation_score: 70,
  fluency_score: 55,
  vocabulary_score: 66,
  clarity_score: 72,
  strip_lengths: [2, 6, 4],
  strip_lost: [false, true, false],
});

before(async () => {
  a = await createAccount('a');
  b = await createAccount('b');
  const { error } = await a.client.from('sessions').insert(sessionRow(a.id));
  assert.equal(error, null);
  const word = await a.client.from('words').insert({
    user_id: a.id, language: 'Spanish', word_key: 'abuela', word: 'abuela', meaning: 'grandmother',
    first_lost_at: sessionId,
  });
  assert.equal(word.error, null);
});

after(async () => {
  await deleteAccount(a);
  await deleteAccount(b);
});

test('A reads their own session', async () => {
  const { data, error } = await a.client.from('sessions').select('client_id, overall_score');
  assert.equal(error, null);
  assert.deepEqual(data, [{ client_id: sessionId, overall_score: 64 }]);
});

test('B reads none of A\'s sessions or words, even by asking for A\'s id', async () => {
  const sessions = await b.client.from('sessions').select('*').eq('user_id', a.id);
  assert.equal(sessions.error, null);
  assert.deepEqual(sessions.data, []);
  const words = await b.client.from('words').select('*').eq('user_id', a.id);
  assert.deepEqual(words.data, []);
});

test('B cannot change or delete A\'s session', async () => {
  const update = await b.client.from('sessions').update({ overall_score: 1 }).eq('user_id', a.id).select();
  assert.deepEqual(update.data, []);
  const remove = await b.client.from('sessions').delete().eq('user_id', a.id).select();
  assert.deepEqual(remove.data, []);
  const check = await a.client.from('sessions').select('overall_score');
  assert.deepEqual(check.data, [{ overall_score: 64 }]);
});

test('B cannot plant a session in A\'s account', async () => {
  const { error } = await b.client.from('sessions').insert(sessionRow(a.id, 'planted'));
  assert.ok(error, 'expected the insert to be refused');
  const check = await a.client.from('sessions').select('client_id');
  assert.equal(check.data?.length, 1);
});

test('B cannot upsert over A\'s session by reusing its id', async () => {
  const { error } = await b.client.from('sessions').upsert(sessionRow(a.id), { onConflict: 'user_id,client_id' });
  assert.ok(error, 'expected the upsert to be refused');
});

test('signed out, the publishable key reaches nothing', async () => {
  const anon = anonClient();
  for (const table of ['profiles', 'sessions', 'session_texts', 'words', 'word_recalls', 'usage_counters']) {
    const { data, error } = await anon.from(table).select('*');
    assert.ok(error || (data ?? []).length === 0, `anon reached ${table}`);
  }
  const usage = await anon.rpc('take_usage', { p_key_hash: 'a'.repeat(64), p_bucket: 'score', p_limit: 5 });
  assert.ok(usage.error, 'anon called take_usage');
});

test('a signed-in person cannot touch the daily limits', async () => {
  const read = await a.client.from('usage_counters').select('*');
  assert.ok(read.error || (read.data ?? []).length === 0);
  const take = await a.client.rpc('take_usage', { p_key_hash: 'a'.repeat(64), p_bucket: 'score', p_limit: 5 });
  assert.ok(take.error, 'a signed-in person called take_usage');
});

test('A cannot upload a transcript until text sync is on', async () => {
  const text = { user_id: a.id, client_id: sessionId, transcription: 'mi abuela' };
  const refused = await a.client.from('session_texts').insert(text);
  assert.ok(refused.error, 'expected the transcript to be refused while sync is off');
  await a.client.from('profiles').insert({ user_id: a.id, sync_text: true });
  const allowed = await a.client.from('session_texts').insert(text);
  assert.equal(allowed.error, null);
  const hidden = await b.client.from('session_texts').select('*');
  assert.deepEqual(hidden.data, []);
  await a.client.from('profiles').update({ sync_text: false }).eq('user_id', a.id);
  const gone = await a.client.from('session_texts').select('*');
  assert.deepEqual(gone.data, []);
});
