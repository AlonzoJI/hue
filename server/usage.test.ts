import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hashIp, readSalt, UsageLimiter } from './usage';

const saltA = 'a1'.repeat(32);
const saltB = 'b2'.repeat(32);
const ip = '203.0.113.42';
const fakeKey = 'sb_secret_unit_test_only';

const closedPort = async () => {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
};

// A stand-in for the database's HTTP API, so the test can switch it between up and down.
let fakeDatabase: Server;
let fakeDatabaseUrl = '';
let databaseUp = true;
const databaseCalls: string[] = [];
let databaseCount = 0;

before(async () => {
  fakeDatabase = createServer((request, response) => {
    const name = request.url?.split('/rpc/')[1] ?? '';
    request.resume();
    if (!databaseUp) {
      response.writeHead(503, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ message: 'down' }));
      return;
    }
    databaseCalls.push(name);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    if (name === 'take_usage') {
      databaseCount += 1;
      response.end(JSON.stringify(5 - databaseCount));
    } else {
      databaseCount -= 1;
      response.end('null');
    }
  });
  await new Promise<void>(resolve => fakeDatabase.listen(0, '127.0.0.1', resolve));
  fakeDatabaseUrl = `http://127.0.0.1:${(fakeDatabase.address() as AddressInfo).port}`;
});

after(() => new Promise<void>(resolve => fakeDatabase.close(() => resolve())));

test('hashIp gives the same 64 hex characters for the same IP and salt', () => {
  const first = hashIp(ip, saltA);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(hashIp(ip, saltA), first);
});

test('hashIp differs by salt and by IP, and never contains the IP', () => {
  assert.notEqual(hashIp(ip, saltA), hashIp(ip, saltB));
  assert.notEqual(hashIp(ip, saltA), hashIp('203.0.113.43', saltA));
  for (const salt of [saltA, saltB]) {
    const hash = hashIp(ip, salt);
    assert.ok(!hash.includes(ip));
    assert.ok(!hash.includes('203'));
  }
});

test('without database settings, the limiter counts in memory', async () => {
  for (const settings of [{}, { salt: saltA }, { supabaseUrl: fakeDatabaseUrl, secretKey: fakeKey }, { supabaseUrl: fakeDatabaseUrl, secretKey: fakeKey, salt: 'not-hex' }]) {
    const limiter = new UsageLimiter({ ...settings, limits: { score: 2 } });
    assert.equal(limiter.usesDatabase, false);
    const first = await limiter.take(ip, 'score');
    assert.equal(first?.store, 'memory');
    assert.equal(first?.remaining, 1);
    assert.equal((await limiter.take(ip, 'score'))?.remaining, 0);
    assert.equal(await limiter.take(ip, 'score'), null);
  }
});

test('when the database cannot be reached, the limiter falls back to memory', async () => {
  const limiter = new UsageLimiter({
    supabaseUrl: `http://127.0.0.1:${await closedPort()}`, secretKey: fakeKey, salt: saltA, limits: { words: 2 },
  });
  assert.equal(limiter.usesDatabase, true);
  const first = await limiter.take(ip, 'words');
  assert.equal(first?.store, 'memory');
  assert.equal(first?.remaining, 1);
  await limiter.take(ip, 'words');
  assert.equal(await limiter.take(ip, 'words'), null);
});

test('when the database is too slow, the limiter falls back to memory within the timeout', async () => {
  const silent = createServer(() => { /* never answers */ });
  await new Promise<void>(resolve => silent.listen(0, '127.0.0.1', resolve));
  try {
    const limiter = new UsageLimiter({
      supabaseUrl: `http://127.0.0.1:${(silent.address() as AddressInfo).port}`, secretKey: fakeKey, salt: saltA, timeoutMs: 200,
    });
    const started = Date.now();
    const ticket = await limiter.take(ip, 'speak');
    assert.equal(ticket?.store, 'memory');
    assert.ok(Date.now() - started < 2000);
  } finally {
    silent.closeAllConnections();
    await new Promise<void>(resolve => silent.close(() => resolve()));
  }
});

test('a give-back goes to memory when the take went to memory, even if the database is back', async () => {
  databaseCalls.length = 0;
  databaseCount = 0;
  const limiter = new UsageLimiter({ supabaseUrl: fakeDatabaseUrl, secretKey: fakeKey, salt: saltA, limits: { score: 1 } });
  databaseUp = false;
  const ticket = await limiter.take(ip, 'score');
  assert.equal(ticket?.store, 'memory');
  databaseUp = true;
  await ticket!.giveBack();
  assert.deepEqual(databaseCalls, [], 'the database got the give-back');
  // The memory count was given back, so one more fits while the database is down again.
  databaseUp = false;
  assert.equal((await limiter.take(ip, 'score'))?.store, 'memory');
  assert.equal(await limiter.take(ip, 'score'), null);
  databaseUp = true;
});

test('a give-back goes to the database when the take went there', async () => {
  databaseCalls.length = 0;
  databaseCount = 0;
  const limiter = new UsageLimiter({ supabaseUrl: fakeDatabaseUrl, secretKey: fakeKey, salt: saltA });
  const ticket = await limiter.take(ip, 'score');
  assert.equal(ticket?.store, 'database');
  assert.equal(ticket?.remaining, 4);
  await ticket!.giveBack();
  assert.deepEqual(databaseCalls, ['take_usage', 'give_back_usage']);
  assert.equal(databaseCount, 0);
});

test('readSalt takes 64 hex characters or 32 bytes of base64, and nothing else', () => {
  assert.equal(readSalt(saltA)?.length, 32);
  const base64 = Buffer.from(saltA, 'hex').toString('base64');
  assert.deepEqual(readSalt(base64), Buffer.from(saltA, 'hex'));
  assert.equal(hashIp(ip, readSalt(base64)!), hashIp(ip, saltA));
  for (const bad of [undefined, '', 'abc', 'zz'.repeat(32), saltA.slice(2), Buffer.alloc(16).toString('base64')]) {
    assert.equal(readSalt(bad), null);
  }
});
