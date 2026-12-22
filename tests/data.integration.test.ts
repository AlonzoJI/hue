// Data controls against the local Supabase: the transcript setting, the export and account deletion.
// Needs the local stack: npm run test:integration. The dev server test also needs `PORT=3003 npm run dev`.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import accountApi from '../api/account';
import { adminClient, createAccount, deleteAccount, type TestAccount } from './helpers/localSupabase';
import { countSyncedTexts, loadTextSync, saveTextSync } from '../account/textSyncSetting';
import { fetchCloudData } from '../account/exportData';

const DEV_SERVER = process.env.HUE_DEV_URL ?? 'http://localhost:3003';
const made: TestAccount[] = [];

const newAccount = async (label: string) => {
  const account = await createAccount(label);
  made.push(account);
  return account;
};

after(async () => {
  // Accounts the tests already deleted are simply not found here.
  for (const account of made) await deleteAccount(account).catch(() => {});
});

const tokenOf = async (account: TestAccount) => {
  const { data } = await account.client.auth.getSession();
  assert.ok(data.session, 'expected a signed-in test account');
  return data.session.access_token;
};

const callApi = (init: RequestInit & { url?: string } = {}) =>
  accountApi.fetch(new Request(init.url ?? 'http://localhost/api/account', { method: 'DELETE', ...init }));

const sessionRow = (userId: string, clientId: string) => ({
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
  challenge_words: [{ word: 'abuela', used: true }],
  strip_lengths: [2, 6, 4],
  strip_lost: [false, true, false],
});

/** Gives the account a row in every table, as a person who practised with text sync on would have. */
const fillAccount = async (account: TestAccount, sessions = 1) => {
  const { client, id } = account;
  const clientIds = Array.from({ length: sessions }, (_, index) => new Date(Date.UTC(2026, 11, 22, 9, index)).toISOString());
  assert.equal((await client.from('profiles').upsert({ user_id: id, sync_text: true })).error, null);
  assert.equal((await client.from('sessions').insert(clientIds.map(clientId => sessionRow(id, clientId)))).error, null);
  assert.equal((await client.from('session_texts').insert(clientIds.map(clientId => ({
    user_id: id, client_id: clientId, transcription: 'Mi abuela hacía tortillas', details: { kept: [{ quote: 'hacía', note: 'past habits' }] },
  })))).error, null);
  assert.equal((await client.from('words').insert({
    user_id: id, language: 'Spanish', word_key: 'comal', word: 'comal', meaning: 'griddle', first_lost_at: clientIds[0],
  })).error, null);
  assert.equal((await client.from('word_recalls').insert({
    user_id: id, language: 'Spanish', word_key: 'comal', session_client_id: clientIds[0], kind: 'lost', at: clientIds[0],
  })).error, null);
  return clientIds;
};

const TABLES = ['profiles', 'sessions', 'session_texts', 'words', 'word_recalls'] as const;

const rowCounts = async (userId: string) => {
  const counts: Record<string, number> = {};
  for (const table of TABLES) {
    const { count, error } = await adminClient().from(table).select('*', { count: 'exact', head: true }).eq('user_id', userId);
    assert.equal(error, null);
    counts[table] = count ?? 0;
  }
  return counts;
};

const userExists = async (userId: string) => {
  const { data, error } = await adminClient().auth.admin.getUserById(userId);
  return !error && data.user?.id === userId;
};

test('the account endpoint refuses other methods', async () => {
  for (const method of ['GET', 'POST', 'PUT', 'PATCH']) {
    const response = await callApi({ method });
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'DELETE');
    assert.deepEqual(await response.json(), { error: 'Use DELETE.' });
  }
});

test('the account endpoint refuses a missing or bad token, without echoing it', async () => {
  const bad = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJub2JvZHkifQ.not-a-signature';
  for (const headers of [{}, { Authorization: '' }, { Authorization: 'Bearer' }, { Authorization: `Basic ${bad}` }, { Authorization: `Bearer ${bad}` }]) {
    const response = await callApi({ headers });
    assert.equal(response.status, 401, JSON.stringify(headers));
    const text = await response.text();
    assert.ok(!text.includes(bad), 'the token was echoed');
    assert.ok(JSON.parse(text).error);
  }
});

test('the account endpoint says 503 when the server has no Supabase settings', async () => {
  const saved = process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
  try {
    const response = await callApi({ headers: { Authorization: 'Bearer anything' } });
    assert.equal(response.status, 503);
  } finally {
    process.env.SUPABASE_SECRET_KEY = saved;
  }
});

test('an account deletes itself, and every row it had is gone; another account is untouched', async () => {
  const deleter = await newAccount('deleter');
  const bystander = await newAccount('bystander');
  await fillAccount(deleter);
  await fillAccount(bystander);
  const bystanderBefore = await rowCounts(bystander.id);
  assert.deepEqual(Object.values(await rowCounts(deleter.id)), [1, 1, 1, 1, 1]);

  // The target can only come from the token. Naming the other account in the body or URL changes nothing.
  const response = await callApi({
    url: `http://localhost/api/account?user_id=${bystander.id}`,
    headers: { Authorization: `Bearer ${await tokenOf(deleter)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: bystander.id, user_id: bystander.id }),
  });
  assert.equal(response.status, 204);

  assert.equal(await userExists(deleter.id), false);
  assert.deepEqual(Object.values(await rowCounts(deleter.id)), [0, 0, 0, 0, 0]);
  assert.equal(await userExists(bystander.id), true);
  assert.deepEqual(await rowCounts(bystander.id), bystanderBefore);
});

test('a deleted account\'s token cannot be used again', async () => {
  const account = await newAccount('twice');
  const token = await tokenOf(account);
  assert.equal((await callApi({ headers: { Authorization: `Bearer ${token}` } })).status, 204);
  const again = await callApi({ headers: { Authorization: `Bearer ${token}` } });
  assert.equal(again.status, 401);
});

test('turning text sync off leaves session_texts empty, and on again starts empty', async () => {
  const account = await newAccount('textsync');
  await fillAccount(account, 3);
  assert.equal(await loadTextSync(account.client, account.id), true);
  assert.equal(await countSyncedTexts(account.client, account.id), 3);

  await saveTextSync(account.client, account.id, false);
  assert.equal(await loadTextSync(account.client, account.id), false);
  const { count } = await adminClient().from('session_texts').select('*', { count: 'exact', head: true }).eq('user_id', account.id);
  assert.equal(count, 0);
  // Scores and words stay.
  assert.equal((await rowCounts(account.id)).sessions, 3);

  await saveTextSync(account.client, account.id, true);
  assert.equal(await loadTextSync(account.client, account.id), true);
  assert.equal(await countSyncedTexts(account.client, account.id), 0);
});

test('turning text sync on creates the profile when it is missing', async () => {
  const account = await newAccount('noprofile');
  assert.equal(await loadTextSync(account.client, account.id), false);
  await saveTextSync(account.client, account.id, true);
  const { data } = await adminClient().from('profiles').select('sync_text').eq('user_id', account.id).single();
  assert.deepEqual(data, { sync_text: true });
});

test('the export reads every row of the account, across pages, and none of anyone else\'s', async () => {
  const account = await newAccount('export');
  const other = await newAccount('export-other');
  const clientIds = await fillAccount(account, 5);
  await fillAccount(other, 2);
  const { rows, skippedRows } = await fetchCloudData(account.client, account.id, 2);
  assert.equal(skippedRows, 0);
  assert.deepEqual(rows.sessions.map(row => row.client_id), clientIds);
  assert.equal(rows.session_texts.length, 5);
  assert.equal(rows.session_texts[0].transcription, 'Mi abuela hacía tortillas');
  assert.equal(rows.profiles.length, 1);
  assert.equal(rows.words[0].word, 'comal');
  assert.equal(rows.word_recalls.length, 1);
  for (const table of TABLES) for (const row of rows[table]) assert.equal(row.user_id, account.id);
});

test('through the dev server, the endpoint answers the same way and deletes the account', async t => {
  const reachable = await fetch(`${DEV_SERVER}/api/account`, { method: 'GET' }).then(() => true, () => false);
  if (!reachable) {
    t.skip(`no dev server at ${DEV_SERVER}`);
    return;
  }
  assert.equal((await fetch(`${DEV_SERVER}/api/account`, { method: 'GET' })).status, 405);
  assert.equal((await fetch(`${DEV_SERVER}/api/account`, { method: 'DELETE' })).status, 401);
  const account = await newAccount('devserver');
  await fillAccount(account);
  const response = await fetch(`${DEV_SERVER}/api/account`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${await tokenOf(account)}` },
  });
  assert.equal(response.status, 204);
  assert.equal(await userExists(account.id), false);
  assert.deepEqual(Object.values(await rowCounts(account.id)), [0, 0, 0, 0, 0]);
});
