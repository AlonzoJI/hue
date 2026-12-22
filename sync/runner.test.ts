import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from './runner';
import { fakeCloud } from './fakeCloud';
import { memoryStore } from './memoryStore';
import { saveLocally, waitingCount } from './engine';
import { sampleRecording } from './sampleRecording';
import type { Cloud } from './types';

const USER = '00000000-0000-0000-0000-000000000003';
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('runner', () => {
  it('runs one sync at a time and runs again when asked meanwhile', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    let active = 0;
    let most = 0;
    let pulls = 0;
    const slow: Cloud = {
      ...fake.cloud,
      pullAll: async () => {
        active += 1; most = Math.max(most, active); pulls += 1;
        await wait(20);
        active -= 1;
        return fake.cloud.pullAll();
      },
    };
    const runner = createRunner({
      storeFor: () => store, cloudFor: async () => slow, textSyncFor: async () => false, onDone: () => {},
    });
    await Promise.all([runner.sync(USER), runner.sync(USER), runner.sync(USER)]);
    assert.equal(most, 1);
    assert.equal(pulls, 2, 'the first sync, then one more for the calls that came in while it ran');
  });

  it('retries after a failure with a growing wait, then stops once it went through', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    await saveLocally(store, [sampleRecording()]);
    const results: boolean[] = [];
    const runner = createRunner({
      storeFor: () => store, cloudFor: async () => fake.cloud, textSyncFor: async () => false,
      onDone: (_user, result) => results.push(result.ok), baseDelayMs: 10,
    });
    fake.failNext(2);
    assert.equal(await runner.sync(USER), false);
    await wait(100);
    assert.deepEqual(results, [false, false, true]);
    assert.equal(await waitingCount(store), 0);
    assert.equal(fake.sessions.size, 1);
  });

  it('does nothing for an account that was stopped', async () => {
    const fake = fakeCloud();
    const store = memoryStore();
    await saveLocally(store, [sampleRecording()]);
    const runner = createRunner({
      storeFor: () => store, cloudFor: async () => fake.cloud, textSyncFor: async () => false, onDone: () => {},
    });
    await runner.stop(USER);
    assert.equal(await runner.sync(USER), false);
    assert.equal(fake.sessions.size, 0);
  });
});
