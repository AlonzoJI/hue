import { useCallback, useEffect, useRef, useState } from 'react';
import { getSpeech } from '../services/geminiService';
import { useSpeech } from './useSpeech';

export type VoiceStatus = 'idle' | 'loading' | 'playing';

/**
 * Reads text aloud with Gemini's natural voice. When that fails (offline, today's limit, an error),
 * it falls back to the device's own voice; `failed` is true only when neither could play.
 */
export const useVoice = (text: string, langCode: string) => {
  const device = useSpeech(langCode);
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [failed, setFailed] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  // Each play gets a number, so audio that arrives after Stop or a new question is ignored.
  const playRef = useRef(0);

  const release = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  }, []);

  const stop = useCallback(() => {
    playRef.current += 1;
    release();
    device.stop();
    setStatus('idle');
  }, [release, device.stop]);

  const play = useCallback(async () => {
    const attempt = ++playRef.current;
    release();
    setFailed(false);
    setStatus('loading');
    try {
      const blob = await getSpeech(text);
      if (attempt !== playRef.current) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      urlRef.current = url;
      audioRef.current = audio;
      audio.onended = () => { if (attempt === playRef.current) { release(); setStatus('idle'); } };
      audio.onerror = () => { if (attempt === playRef.current) { release(); setStatus('idle'); } };
      await audio.play();
      if (attempt === playRef.current) setStatus('playing');
    } catch {
      if (attempt !== playRef.current) return;
      release();
      if (device.available) {
        device.speak(text);
        setStatus('playing');
      } else {
        setStatus('idle');
        setFailed(true);
      }
    }
  }, [text, release, device.available, device.speak]);

  // The device voice ends on its own; follow it back to idle.
  useEffect(() => {
    if (status === 'playing' && !audioRef.current && !device.speaking) setStatus('idle');
  }, [status, device.speaking]);

  // A new question, or leaving the screen, stops whatever is being read.
  useEffect(() => () => stop(), [text, stop]);

  return { status, failed, play, stop };
};
