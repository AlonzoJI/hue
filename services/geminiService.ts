import { AIFeedback, Background, LocalizedTopic, ProficiencyLevel } from '../types';
import type { EvaluationCounts } from '../api/gemini';
import { noteLimitReached, noteScoredRecording } from '../utils/dailyLimit';

const API_URL = '/api/gemini';
const MAX_AUDIO_CHARS = 4_000_000;

const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const dataUrl = reader.result as string;
            resolve(dataUrl.slice(dataUrl.indexOf(',') + 1));
        };
        reader.onerror = () => reject(new Error('Could not read the recording.'));
        reader.readAsDataURL(blob);
    });

class ApiError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

const callApi = async <T>(body: Record<string, unknown>): Promise<T> => {
    let response: Response;
    try {
        response = await fetch(API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error('Could not reach the coach. Check your connection and try again.');
    }

    const data = await response.json().catch(() => null);
    if (!response.ok) {
        throw new ApiError(response.status, data?.error || 'The coach could not respond. Please try again.');
    }
    return data as T;
};

const isLocalizedTopic = (value: any): value is LocalizedTopic =>
    typeof value?.prompt === 'string'
    && Array.isArray(value.followUps) && value.followUps.every((q: unknown) => typeof q === 'string')
    && Array.isArray(value.words) && value.words.every((w: any) => typeof w?.word === 'string' && typeof w?.meaning === 'string');

/**
 * Today's question, follow-ups and practice words in the target language.
 * Results are kept for the browser session, so coming back to the practice screen costs nothing.
 */
export const getLocalizedTopic = async (
    topicId: string,
    targetLanguage: string,
    proficiency: ProficiencyLevel,
    background: Background
): Promise<LocalizedTopic> => {
    const cacheKey = `hue-topic:${topicId}:${proficiency}:${targetLanguage}:${background.variety}`;
    try {
        const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
        if (isLocalizedTopic(cached)) return cached;
    } catch {
        // A broken cache entry is fetched again.
    }

    const topic = await callApi<LocalizedTopic>({ action: 'words', topicId, targetLanguage, proficiency, background });
    if (!isLocalizedTopic(topic)) throw new Error('The question did not load.');
    try {
        sessionStorage.setItem(cacheKey, JSON.stringify(topic));
    } catch {
        // Storage full or blocked: the result still works for this view.
    }
    return topic;
};

const isCounts = (value: any): value is EvaluationCounts =>
    Number.isFinite(value?.targetWords) && Number.isFinite(value?.otherWords) && typeof value?.onTopic === 'boolean';

export const evaluateSpeech = async (
    audioBlob: Blob,
    targetLanguage: string,
    proficiency: ProficiencyLevel,
    topicId: string,
    challengeWords: string[],
    userName: string,
    background: Background
): Promise<{ transcription: string; feedback: AIFeedback; counts: EvaluationCounts | null }> => {
    const audio = await blobToBase64(audioBlob);
    if (audio.length > MAX_AUDIO_CHARS) {
        throw new Error('That recording is too long. Please record a shorter answer.');
    }
    const mimeType = audioBlob.type.split(';')[0].trim() || 'audio/webm';

    try {
        const { remaining, counts, ...result } = await callApi<{ transcription: string; feedback: AIFeedback; counts?: EvaluationCounts; remaining?: number }>({
            action: 'evaluate',
            audio,
            mimeType,
            targetLanguage,
            proficiency,
            background,
            topicId,
            challengeWords,
            userName,
        });
        noteScoredRecording(remaining);
        return { ...result, counts: isCounts(counts) ? counts : null };
    } catch (error) {
        if (error instanceof ApiError && error.status === 429) noteLimitReached();
        throw error;
    }
};

const VOICE_CACHE = 'hue-voice-v1';

/** A stable key for a piece of text, so the same question is only read by Gemini once per device. */
const voiceKey = async (text: string) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `/voice/${hex}.wav`;
};

const base64ToBlob = (base64: string, type: string) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type });
};

/**
 * The text read aloud by Gemini's speech model, as a WAV blob. The first read is saved on this
 * device, so playing the same question again costs nothing and works offline.
 */
export const getSpeech = async (text: string): Promise<Blob> => {
    const cache = typeof caches !== 'undefined' && typeof crypto?.subtle !== 'undefined'
        ? await caches.open(VOICE_CACHE).catch(() => null)
        : null;
    const key = cache ? await voiceKey(text) : null;
    if (cache && key) {
        const saved = await cache.match(key).catch(() => undefined);
        if (saved) return saved.blob();
    }

    const { audio, mimeType } = await callApi<{ audio: string; mimeType: string }>({ action: 'speak', text });
    if (typeof audio !== 'string' || !audio) throw new Error('The voice did not load.');
    const blob = base64ToBlob(audio, mimeType || 'audio/wav');
    if (cache && key) {
        // Saving is a bonus: a full or blocked cache still plays this time.
        await cache.put(key, new Response(blob, { headers: { 'Content-Type': blob.type } })).catch(() => {});
    }
    return blob;
};
