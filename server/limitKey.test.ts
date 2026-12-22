import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitKey } from './limitKey';

test('every address in one IPv6 /64 counts as one visitor', () => {
  const keys = ['2001:db8:abcd:12::1', '2001:db8:abcd:12::2', '2001:db8:abcd:12:ffff:ffff:ffff:ffff', '2001:0DB8:ABCD:0012:0:0:0:9']
    .map(limitKey);
  assert.equal(new Set(keys).size, 1);
  assert.equal(keys[0], '2001:db8:abcd:12::/64');
});

test('different /64 blocks count separately', () => {
  assert.notEqual(limitKey('2001:db8:abcd:12::1'), limitKey('2001:db8:abcd:13::1'));
});

test('IPv4 written as IPv6 counts as the IPv4 address', () => {
  assert.equal(limitKey('::ffff:198.51.100.201'), '198.51.100.201');
  assert.equal(limitKey('::ffff:c633:64c9'), '198.51.100.201');
  assert.equal(limitKey('198.51.100.201'), '198.51.100.201');
});

test('anything that is not an IP address still gets a stable key', () => {
  assert.equal(limitKey('unknown'), 'other:unknown');
  assert.equal(limitKey(' [2001:db8::1] '), '2001:db8:0:0::/64');
});
