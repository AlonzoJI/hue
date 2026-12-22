/** Gemini speech comes back as 24 kHz, mono, 16-bit PCM unless its type says otherwise. */
const DEFAULT_SAMPLE_RATE = 24000;

/** True when the bytes already start with a WAV (RIFF) header. */
export const isWav = (bytes: Uint8Array) =>
  bytes.length >= 12
  && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'
  && String.fromCharCode(...bytes.subarray(8, 12)) === 'WAVE';

/** The sample rate in a type such as "audio/L16;codec=pcm;rate=24000", or the default. */
export const sampleRateOf = (mimeType: string) => {
  const rate = Number(/rate=(\d+)/i.exec(mimeType)?.[1]);
  return Number.isInteger(rate) && rate > 0 ? rate : DEFAULT_SAMPLE_RATE;
};

/** Wraps raw 16-bit mono PCM in a WAV header so any browser can play it. */
export const pcmToWav = (pcm: Uint8Array, sampleRate = DEFAULT_SAMPLE_RATE): Uint8Array => {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  const channels = 1;
  const bytesPerSample = 2;
  text(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // Size of the format block
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, bytesPerSample * 8, true);
  text(36, 'data');
  view.setUint32(40, pcm.length, true);

  const wav = new Uint8Array(44 + pcm.length);
  wav.set(new Uint8Array(header), 0);
  wav.set(pcm, 44);
  return wav;
};

/** Audio from Gemini as a playable WAV: kept as is when it is already WAV, wrapped when it is raw PCM. */
export const toWav = (bytes: Uint8Array, mimeType: string): Uint8Array =>
  isWav(bytes) ? bytes : pcmToWav(bytes, sampleRateOf(mimeType));
