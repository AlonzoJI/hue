import { AIFeedback, Background, ProficiencyLevel } from '../types';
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

export const getChallengeWords = async (
    prompt: string,
    targetLanguage: string,
    proficiency: ProficiencyLevel,
    background: Background
): Promise<string[]> => {
    const { words } = await callApi<{ words: string[] }>({ action: 'words', prompt, targetLanguage, proficiency, background });
    return words;
};

export const evaluateSpeech = async (
    audioBlob: Blob,
    targetLanguage: string,
    proficiency: ProficiencyLevel,
    dailyPrompt: string,
    challengeWords: string[],
    userName: string,
    background: Background
): Promise<{ transcription: string; feedback: AIFeedback }> => {
    const audio = await blobToBase64(audioBlob);
    if (audio.length > MAX_AUDIO_CHARS) {
        throw new Error('That recording is too long. Please record a shorter answer.');
    }
    const mimeType = audioBlob.type.split(';')[0].trim() || 'audio/webm';

    try {
        const { remaining, ...result } = await callApi<{ transcription: string; feedback: AIFeedback; remaining?: number }>({
            action: 'evaluate',
            audio,
            mimeType,
            targetLanguage,
            proficiency,
            background,
            prompt: dailyPrompt,
            challengeWords,
            userName,
        });
        noteScoredRecording(remaining);
        return result;
    } catch (error) {
        if (error instanceof ApiError && error.status === 429) noteLimitReached();
        throw error;
    }
};
