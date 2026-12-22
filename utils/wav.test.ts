import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWav, pcmToWav, sampleRateOf, toWav } from './wav';

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

test('pcmToWav writes a 44-byte header for 16-bit mono audio', () => {
  const pcm = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const wav = pcmToWav(pcm, 24000);
  const view = new DataView(wav.buffer);
  assert.equal(wav.length, 50);
  assert.equal(ascii(wav, 0, 4), 'RIFF');
  assert.equal(view.getUint32(4, true), 42);
  assert.equal(ascii(wav, 8, 16), 'WAVEfmt ');
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 24000);
  assert.equal(view.getUint32(28, true), 48000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(ascii(wav, 36, 40), 'data');
  assert.equal(view.getUint32(40, true), 6);
  assert.deepEqual([...wav.subarray(44)], [1, 2, 3, 4, 5, 6]);
});

test('sampleRateOf reads the rate from the type, or falls back to 24 kHz', () => {
  assert.equal(sampleRateOf('audio/L16;codec=pcm;rate=16000'), 16000);
  assert.equal(sampleRateOf('audio/l16'), 24000);
  assert.equal(sampleRateOf(''), 24000);
});

test('toWav keeps WAV audio as it is and wraps raw PCM', () => {
  const wav = pcmToWav(new Uint8Array([9, 9]), 24000);
  assert.equal(isWav(wav), true);
  assert.equal(toWav(wav, 'audio/wav'), wav);
  const wrapped = toWav(new Uint8Array([9, 9]), 'audio/L16;rate=8000');
  assert.equal(isWav(wrapped), true);
  assert.equal(new DataView(wrapped.buffer).getUint32(24, true), 8000);
});
