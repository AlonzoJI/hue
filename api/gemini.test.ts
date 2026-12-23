import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setFakePieces } from '../server/fakeGemini';
import type { WordGap } from '../types';

// The evaluate request from end to end, against the fake Gemini only. The real one is never called:
// the key is cleared and the fake is switched on before any request.

const saved = { ...process.env };
// Loaded once the settings below are cleared, so the daily limits are counted in memory, never in a database.
let handler: typeof import('./gemini').default;
before(async () => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  delete process.env.HUE_FAKE_PIECES;
  delete process.env.VERCEL_ENV;
  process.env.NODE_ENV = 'test';
  process.env.HUE_FAKE_GEMINI = '1';
  handler = (await import('./gemini')).default;
});
after(() => {
  for (const key of ['GEMINI_API_KEY', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'HUE_FAKE_PIECES', 'VERCEL_ENV', 'NODE_ENV', 'HUE_FAKE_GEMINI']) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});
afterEach(() => setFakePieces(null));

let ip = 0;
const evaluate = async () => {
  ip += 1;
  const response = await handler.fetch(new Request('http://localhost/api/gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-real-ip': `10.0.0.${ip}` },
    body: JSON.stringify({
      action: 'evaluate',
      audio: 'AAAA',
      mimeType: 'audio/webm',
      targetLanguage: 'Spanish',
      proficiency: 'Rusty',
      background: { origin: 'home', gap: '5-15', variety: '' },
      topicId: 'food',
      challengeWords: [],
      userName: 'Tester',
    }),
  }));
  assert.equal(response.status, 200);
  return (await response.json()) as { feedback: { gaps: WordGap[] } };
};

/** Every made-up answer once. */
const allGaps = async () => {
  const gaps: WordGap[] = [];
  for (let i = 0; i < 3; i += 1) gaps.push(...(await evaluate()).feedback.gaps);
  return gaps;
};

describe('evaluate with sentence pieces', () => {
  it('returns pieces that join back into each corrected sentence', async () => {
    const gaps = await allGaps();
    assert.equal(gaps.length, 4);
    for (const gap of gaps) {
      assert.ok(gap.pieces && gap.pieces.length > 0, gap.example);
      assert.equal(gap.pieces.map(piece => piece.text).join(''), gap.example);
      assert.ok(gap.pieces.some(piece => piece.text.trim().replace(/[.,]$/, '') === gap.word), gap.word);
    }
  });

  for (const mode of ['broken', 'missing', 'many'] as const) {
    it(`keeps every gap but drops the pieces when they are ${mode}`, async () => {
      setFakePieces(mode);
      const gaps = await allGaps();
      assert.equal(gaps.length, 4);
      for (const gap of gaps) {
        assert.equal('pieces' in gap, false, gap.example);
        assert.ok(gap.example.length > 0);
      }
    });
  }
});
