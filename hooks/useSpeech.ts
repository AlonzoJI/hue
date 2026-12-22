import { useCallback, useEffect, useState } from 'react';

const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** The best voice on this device for a language code such as "es", or null when there is none. */
const findVoice = (langCode: string) => {
  const matches = window.speechSynthesis.getVoices()
    .filter(voice => voice.lang.toLowerCase().replace('_', '-').split('-')[0] === langCode);
  return matches.find(v => v.default) ?? matches.find(v => v.localService) ?? matches[0] ?? null;
};

/**
 * Reads text aloud with the browser's speechSynthesis. `available` is false when the device
 * has no voice for the language, so callers can hide the button.
 */
export const useSpeech = (langCode: string) => {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!supported()) return;
    // Voices often load after the page, so look again when the list changes.
    const pick = () => setVoice(findVoice(langCode));
    pick();
    window.speechSynthesis.addEventListener('voiceschanged', pick);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', pick);
  }, [langCode]);

  const stop = useCallback(() => {
    if (supported()) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  const speak = useCallback((text: string) => {
    if (!supported() || !voice) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.9;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  }, [voice]);

  // Leaving the screen or changing language stops any speech in progress.
  useEffect(() => stop, [stop, langCode]);

  return { available: !!voice, speaking, speak, stop };
};
