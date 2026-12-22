// Learner settings against the local Supabase with real accounts. Each "browser" is an in-memory store.
// Needs the local stack: npm run db:start, then npm run test:integration.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAccount, deleteAccount, type TestAccount } from './helpers/localSupabase';
import { readCloudSettings, readLocalSettings, syncLearnerSettings, touchLocalSettings, writeLocalSettings, type LearnerSettings } from '../account/learnerSettings';

const browser = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  } as Storage;
};

const spanish: LearnerSettings = {
  language: 'Spanish',
  stage: 'Rusty',
  background: { origin: 'home', gap: 'over-15', variety: 'Guatemalan' },
  updatedAt: '2026-12-22T09:00:00.000Z',
};

let a: TestAccount;
let b: TestAccount;

describe('learner settings follow the account', () => {
  before(async () => {
    a = await createAccount('settings-a');
    b = await createAccount('settings-b');
  });
  after(async () => {
    await deleteAccount(a);
    await deleteAccount(b);
  });

  it('the first browser sends its settings to an empty account', async () => {
    const laptop = browser();
    writeLocalSettings(spanish, laptop);
    const shown = await syncLearnerSettings(a.client, a.id, laptop);
    assert.deepEqual(shown, spanish);
    assert.deepEqual(await readCloudSettings(a.client, a.id), spanish);
  });

  it('a new browser takes them, so only the name is left to ask', async () => {
    const phone = browser();
    const shown = await syncLearnerSettings(a.client, a.id, phone);
    assert.deepEqual(shown, spanish);
    assert.deepEqual(readLocalSettings(phone), spanish);
  });

  it('a later change on one browser reaches the other', async () => {
    const phone = browser();
    await syncLearnerSettings(a.client, a.id, phone);
    writeLocalSettings({ ...spanish, stage: 'Understanding' }, phone);
    touchLocalSettings(new Date('2026-12-22T12:00:00Z'), phone);
    await syncLearnerSettings(a.client, a.id, phone);

    const laptop = browser();
    writeLocalSettings(spanish, laptop);
    const shown = await syncLearnerSettings(a.client, a.id, laptop);
    assert.equal(shown?.stage, 'Understanding');
    assert.equal(readLocalSettings(laptop)?.stage, 'Understanding');
  });

  it('another account never sees them', async () => {
    assert.equal(await readCloudSettings(b.client, a.id), null);
    const { data } = await b.client.from('profiles').select('language').eq('user_id', a.id);
    assert.deepEqual(data, []);
    const fresh = browser();
    assert.equal(await syncLearnerSettings(b.client, b.id, fresh), null);
  });

  it('the database refuses a stage or background the app does not know', async () => {
    const stage = await a.client.from('profiles').update({ stage: 'Expert' }).eq('user_id', a.id);
    assert.equal(stage.error?.code, '23514');
    const origin = await a.client.from('profiles').update({ origin: 'internet' }).eq('user_id', a.id);
    assert.equal(origin.error?.code, '23514');
  });
});
