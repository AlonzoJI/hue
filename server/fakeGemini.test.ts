import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeGeminiOn } from './fakeGemini';

const saved = { ...process.env };
afterEach(() => {
  for (const key of ['HUE_FAKE_GEMINI', 'VERCEL_ENV', 'NODE_ENV']) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

test('the fake is off unless asked for', () => {
  delete process.env.HUE_FAKE_GEMINI;
  assert.equal(fakeGeminiOn(), false);
});

test('the fake turns on with HUE_FAKE_GEMINI=1 outside production', () => {
  process.env.HUE_FAKE_GEMINI = '1';
  delete process.env.VERCEL_ENV;
  process.env.NODE_ENV = 'development';
  assert.equal(fakeGeminiOn(), true);
});

test('the fake never runs on a Vercel production deployment', () => {
  process.env.HUE_FAKE_GEMINI = '1';
  process.env.VERCEL_ENV = 'production';
  assert.equal(fakeGeminiOn(), false);
});

test('the fake never runs in a production build', () => {
  process.env.HUE_FAKE_GEMINI = '1';
  delete process.env.VERCEL_ENV;
  process.env.NODE_ENV = 'production';
  assert.equal(fakeGeminiOn(), false);
});
