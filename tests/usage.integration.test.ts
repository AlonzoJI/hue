// Daily limits kept in the local Supabase. Needs the local stack: npm run test:integration.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { adminClient, localUrl } from './helpers/localSupabase';
import { hashIp, readSalt, UsageLimiter, usageSettingsFromEnv } from '../server/usage';
import { limitKey } from '../server/limitKey';

// A documentation-range IP that no other test uses, so counts start at zero.
// A random address in the 198.18.0.0/15 benchmarking range, so runs don't share a count.
const ip = `198.${randomInt(18, 20)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
const settings = () => {
  localUrl();
  return usageSettingsFromEnv();
};
const keyHash = () => hashIp(limitKey(ip), readSalt(process.env.IP_HASH_SALT)!);

after(async () => {
  await adminClient().from('usage_counters').delete().eq('key_hash', keyHash());
});

test('limits survive a restart: a new limiter sees the earlier count', async () => {
  const first = new UsageLimiter(settings());
  assert.equal(first.usesDatabase, true);
  const one = await first.take(ip, 'score');
  assert.equal(one?.store, 'database');
  const limit = first.limitFor('score');
  assert.equal(one?.remaining, limit - 1);
  await first.take(ip, 'score');

  const restarted = new UsageLimiter(settings());
  const three = await restarted.take(ip, 'score');
  assert.equal(three?.store, 'database');
  assert.equal(three?.remaining, limit - 3);

  // Use up the rest, then the next is refused.
  for (let left = three!.remaining; left > 0; left -= 1) await restarted.take(ip, 'score');
  assert.equal(await restarted.take(ip, 'score'), null);
  assert.equal(await new UsageLimiter(settings()).take(ip, 'score'), null);
});

test('a give-back lands in the database', async () => {
  const limiter = new UsageLimiter(settings());
  const ticket = await limiter.take(ip, 'speak');
  assert.equal(ticket?.store, 'database');
  const before = await adminClient().from('usage_counters').select('count').eq('key_hash', keyHash()).eq('bucket', 'speak').single();
  await ticket!.giveBack();
  const after = await adminClient().from('usage_counters').select('count').eq('key_hash', keyHash()).eq('bucket', 'speak').single();
  assert.equal(after.data?.count, before.data!.count - 1);
});

test('usage_counters holds hashes only, never an IP', async () => {
  const { data, error } = await adminClient().from('usage_counters').select('*');
  assert.equal(error, null);
  assert.ok((data ?? []).some(row => row.key_hash === keyHash()), 'expected this test\'s row');
  for (const row of data ?? []) {
    assert.match(row.key_hash, /^[0-9a-f]{64}$/);
    for (const value of Object.values(row).map(String)) {
      assert.ok(!value.includes(ip), 'an IP was stored');
      assert.ok(!/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(value), 'something shaped like an IPv4 address was stored');
      assert.ok(!/[0-9a-f]{0,4}:[0-9a-f]{0,4}:/i.test(value), 'something shaped like an IPv6 address was stored');
    }
  }
});
