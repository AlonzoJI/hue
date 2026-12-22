import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import type { AIFeedback } from '../types';
import { DAILY_RECORDING_LIMIT, utcDay } from '../utils/dailyLimit.js';

// Checked against ai.google.dev/gemini-api/docs/models on 2026-12-21: stable, takes audio, supports structured output.
const MODEL = 'gemini-3.1-flash-lite';
const MAX_AUDIO_CHARS = 4_000_000;
const MAX_BODY_CHARS = MAX_AUDIO_CHARS + 20_000;

// Gemini's documented audio types. Safari records audio/mp4 (AAC), which Gemini lists as audio/m4a.
const GEMINI_AUDIO_TYPE: Record<string, string> = {
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/mp4': 'audio/m4a',
  'audio/m4a': 'audio/m4a',
  'audio/x-m4a': 'audio/m4a',
  'audio/aac': 'audio/aac',
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mp3',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
};

const levelSchema = z.enum(['Beginner', 'Intermediate', 'Expert']);
const languageSchema = z.string().trim().min(2).max(40).regex(/^[\p{L} ()'-]+$/u);
const promptSchema = z.string().trim().min(1).max(300);

const wordsRequestSchema = z.object({
  action: z.literal('words'),
  prompt: promptSchema,
  targetLanguage: languageSchema,
  proficiency: levelSchema,
});

const evaluateRequestSchema = z.object({
  action: z.literal('evaluate'),
  audio: z.string().min(1).max(MAX_AUDIO_CHARS).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  mimeType: z.string().refine(type => type in GEMINI_AUDIO_TYPE),
  targetLanguage: languageSchema,
  proficiency: levelSchema,
  prompt: promptSchema,
  challengeWords: z.array(z.string().trim().min(1).max(40)).max(6),
  userName: z.string().trim().min(1).max(60),
});

const requestSchema = z.discriminatedUnion('action', [wordsRequestSchema, evaluateRequestSchema]);

type WordsRequest = z.infer<typeof wordsRequestSchema>;
type EvaluateRequest = z.infer<typeof evaluateRequestSchema>;

const scoreSchema = z.object({ score: z.number(), feedback: z.string() });
const modelFeedbackSchema = z.object({
  transcription: z.string(),
  feedback: z.object({
    grammar: scoreSchema,
    pronunciation: scoreSchema,
    fluency: scoreSchema,
    vocabulary: scoreSchema,
    clarity: scoreSchema,
    challengeWordsUsed: z.array(z.object({ word: z.string(), used: z.boolean(), feedback: z.string() })),
  }),
});

class PublicError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (status: number, body: unknown) => Response.json(body, { status });

// Scored recordings per IP per UTC day. This count lives in memory, so it resets on a cold start
// and each function instance keeps its own. Good enough for now; move it to a shared store later.
const recordingsByIp = new Map<string, { day: string; count: number }>();

const clientIp = (request: Request) =>
  request.headers.get('x-real-ip')
  ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  ?? 'unknown';

/** Holds one of today's recordings for this IP, or returns null when none are left. */
const reserveRecording = (ip: string) => {
  const today = utcDay();
  if (recordingsByIp.size > 10_000) {
    for (const [key, entry] of recordingsByIp) if (entry.day !== today) recordingsByIp.delete(key);
  }
  const entry = recordingsByIp.get(ip);
  const used = entry?.day === today ? entry.count : 0;
  if (used >= DAILY_RECORDING_LIMIT) return null;
  recordingsByIp.set(ip, { day: today, count: used + 1 });
  return DAILY_RECORDING_LIMIT - (used + 1);
};

/** Gives the recording back when scoring failed, so a failure never uses one up. */
const releaseRecording = (ip: string) => {
  const entry = recordingsByIp.get(ip);
  if (entry?.day === utcDay() && entry.count > 0) entry.count -= 1;
};

let client: GoogleGenAI | null = null;
const getClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new PublicError(500, 'The coach is not set up yet. Please try again later.');
  client ??= new GoogleGenAI({ apiKey });
  return client;
};

const readRequest = async (request: Request) => {
  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) throw new PublicError(413, 'That recording is too long. Please record a shorter answer.');
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new PublicError(400, 'The request was not valid JSON.');
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join('.') || 'request';
    if (field === 'audio' && typeof (body as { audio?: unknown }).audio === 'string'
      && (body as { audio: string }).audio.length > MAX_AUDIO_CHARS) {
      throw new PublicError(413, 'That recording is too long. Please record a shorter answer.');
    }
    throw new PublicError(400, `Invalid request: check "${field}".`);
  }
  return parsed.data;
};

const clampScore = (score: number) => Math.max(0, Math.min(100, Math.round(score)));

const getWords = async (input: WordsRequest): Promise<string[]> => {
  const systemInstruction = `You are an expert language curriculum designer. Generate exactly 4 challenging but appropriate vocabulary words or short idioms IN ${input.targetLanguage} for a user learning ${input.targetLanguage} at a **${input.proficiency}** level.

Rules:
1. The words MUST be written in ${input.targetLanguage}, not in English.
2. **Beginner**: Use ONLY high-frequency, daily survival words (A1/A2). NO abstract concepts or rare idioms.
3. **Intermediate**: Use conversational connectors, B1/B2 nouns/verbs.
4. **Expert**: Use C1/C2 nuanced vocabulary, formal terms, or native idioms.
5. The words must be relevant to the topic: "${input.prompt}".
6. Return ONLY a JSON array of strings.`;

  const response = await getClient().models.generateContent({
    model: MODEL,
    contents: `Generate words for: "${input.prompt}"`,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
  });

  const words = z.array(z.string()).parse(JSON.parse(response.text ?? ''));
  return words.map(word => word.trim()).filter(Boolean).slice(0, 4);
};

const feedbackItemSchema = {
  type: Type.OBJECT,
  properties: {
    score: { type: Type.NUMBER, description: 'Strict score from 1 to 100.' },
    feedback: { type: Type.STRING, description: '1-2 short, constructive bullet points.' },
  },
  required: ['score', 'feedback'],
};

const feedbackResponseSchema = {
  type: Type.OBJECT,
  properties: {
    transcription: { type: Type.STRING, description: 'The verbatim transcription.' },
    feedback: {
      type: Type.OBJECT,
      properties: {
        grammar: { ...feedbackItemSchema, description: 'Evaluation of syntax, verb conjugation, and sentence logic.' },
        pronunciation: feedbackItemSchema,
        fluency: feedbackItemSchema,
        vocabulary: feedbackItemSchema,
        clarity: { ...feedbackItemSchema, description: 'Evaluation of how clear the speech was AND IF IT DIRECTLY ANSWERED THE PROMPT.' },
        challengeWordsUsed: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              word: { type: Type.STRING },
              used: { type: Type.BOOLEAN },
              feedback: { type: Type.STRING },
            },
            required: ['word', 'used', 'feedback'],
          },
        },
      },
      required: ['grammar', 'pronunciation', 'fluency', 'vocabulary', 'clarity', 'challengeWordsUsed'],
    },
  },
  required: ['transcription', 'feedback'],
};

const evaluate = async (input: EvaluateRequest): Promise<{ transcription: string; feedback: AIFeedback }> => {
  const systemInstruction = `You are 'Hue', a strict but helpful language examiner. You are evaluating ${input.userName}, a ${input.proficiency} level learner of ${input.targetLanguage}.

**SCORING RUBRIC (STRICT):**

1. **PROMPT ALIGNMENT (CRITICAL):**
   - The user MUST answer the prompt: "${input.prompt}".
   - If the user speaks about something else, the **Clarity** score must be **< 40**. No exceptions.

2. **GRAMMAR & LOGIC:**
   - Analyze sentence structure rigorously.
   - If sentences do not make logical sense (word salad), **Grammar** score is < 30.
   - **Score Guide:**
     - 90-100: Perfect native-like usage.
     - 70-89: Understandable but with errors.
     - < 60: Major errors that impede understanding.

3. **Challenge Words:** Check if ${input.userName} used: [${input.challengeWords.join(', ')}].

4. **Feedback Style:** Be direct. Address ${input.userName} by name occasionally in the feedback text if it feels natural.`;

  const response = await getClient().models.generateContent({
    model: MODEL,
    contents: {
      parts: [
        { inlineData: { mimeType: GEMINI_AUDIO_TYPE[input.mimeType], data: input.audio } },
        { text: `Evaluate this audio response to the prompt: "${input.prompt}".` },
      ],
    },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: feedbackResponseSchema,
    },
  });

  const parsed = modelFeedbackSchema.parse(JSON.parse(response.text ?? ''));
  const { grammar, pronunciation, fluency, vocabulary, clarity, challengeWordsUsed } = parsed.feedback;
  const items = { grammar, pronunciation, fluency, vocabulary, clarity };
  const scored = Object.fromEntries(
    Object.entries(items).map(([key, item]) => [key, { score: clampScore(item.score), feedback: item.feedback }]),
  ) as Pick<AIFeedback, keyof typeof items>;
  const subScores = Object.values(scored).map(item => item.score);

  return {
    transcription: parsed.transcription,
    feedback: {
      ...scored,
      overallScore: Math.round(subScores.reduce((sum, score) => sum + score, 0) / subScores.length),
      challengeWordsUsed,
    },
  };
};

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Use POST.' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json', Allow: 'POST' },
      });
    }

    try {
      const input = await readRequest(request);
      if (input.action === 'words') return json(200, { words: await getWords(input) });

      const ip = clientIp(request);
      const remaining = reserveRecording(ip);
      if (remaining === null) {
        return json(429, {
          error: `You've used all ${DAILY_RECORDING_LIMIT} scored recordings for today. More open at midnight UTC.`,
          remaining: 0,
        });
      }
      try {
        return json(200, { ...(await evaluate(input)), remaining });
      } catch (error) {
        releaseRecording(ip);
        throw error;
      }
    } catch (error) {
      if (error instanceof PublicError) return json(error.status, { error: error.message });
      console.error('Gemini request failed:', error instanceof Error ? error.message : error);
      return json(502, { error: 'The coach could not respond. Please try again.' });
    }
  },
};
