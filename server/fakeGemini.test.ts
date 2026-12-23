import { afterEach, describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeGeminiOn, fakeGenAI, setFakePieces } from './fakeGemini';
import { checkPieces } from '../utils/sentencePieces';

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

describe('the fake corrected sentences', () => {
  const evaluateParams = { model: 'fake', contents: {}, config: { responseSchema: { properties: { transcription: {} } } } };
  type FakeGap = { word: string; example: string; pieces?: unknown };
  const fakeGaps = async () => {
    const gaps: FakeGap[] = [];
    // Three calls cover every made-up answer once.
    for (let i = 0; i < 3; i += 1) {
      const reply = await fakeGenAI.models.generateContent(evaluateParams);
      gaps.push(...JSON.parse((reply as { text: string }).text).gaps);
    }
    return gaps;
  };
  afterEach(() => setFakePieces(null));

  it('sends pieces that pass the check by default', async () => {
    delete process.env.HUE_FAKE_PIECES;
    const gaps = await fakeGaps();
    assert.equal(gaps.length, 4);
    for (const gap of gaps) assert.ok(checkPieces(gap.pieces, gap.example, gap.word, 'es'), gap.example);
  });

  for (const mode of ['broken', 'missing', 'many'] as const) {
    it(`sends pieces the check drops when set to ${mode}`, async () => {
      setFakePieces(mode);
      const gaps = await fakeGaps();
      assert.equal(gaps.length, 4);
      for (const gap of gaps) assert.equal(checkPieces(gap.pieces, gap.example, gap.word, 'es'), undefined, gap.example);
      if (mode === 'missing') assert.ok(gaps.every(gap => !('pieces' in gap)));
    });
  }

  it('reads the mode from HUE_FAKE_PIECES when no test set one', async () => {
    process.env.HUE_FAKE_PIECES = 'broken';
    try {
      const gaps = await fakeGaps();
      assert.ok(gaps.every(gap => checkPieces(gap.pieces, gap.example, gap.word, 'es') === undefined));
    } finally {
      delete process.env.HUE_FAKE_PIECES;
    }
  });
});
