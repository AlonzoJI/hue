import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { BACKGROUND_GAPS, BACKGROUND_ORIGINS, STAGES, VARIETY_MAX_LENGTH, type AIFeedback } from '../types.js';
import { describeLearner, VARIETY_PATTERN } from '../utils/learner.js';
import { findTopic, TOPIC_IDS } from '../prompts.js';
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

const levelSchema = z.enum(STAGES);
const backgroundSchema = z.object({
  origin: z.enum(BACKGROUND_ORIGINS),
  gap: z.enum(BACKGROUND_GAPS),
  variety: z.string().trim().max(VARIETY_MAX_LENGTH).regex(VARIETY_PATTERN),
});
const languageSchema = z.string().trim().min(2).max(40).regex(/^[\p{L} ()'-]+$/u);
const topicSchema = z.enum(TOPIC_IDS);

const wordsRequestSchema = z.object({
  action: z.literal('words'),
  topicId: topicSchema,
  targetLanguage: languageSchema,
  proficiency: levelSchema,
  background: backgroundSchema,
});

const evaluateRequestSchema = z.object({
  action: z.literal('evaluate'),
  audio: z.string().min(1).max(MAX_AUDIO_CHARS).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  mimeType: z.string().refine(type => type in GEMINI_AUDIO_TYPE),
  targetLanguage: languageSchema,
  proficiency: levelSchema,
  background: backgroundSchema,
  topicId: topicSchema,
  challengeWords: z.array(z.string().trim().min(1).max(40)).max(6),
  userName: z.string().trim().min(1).max(60),
});

const requestSchema = z.discriminatedUnion('action', [wordsRequestSchema, evaluateRequestSchema]);

type WordsRequest = z.infer<typeof wordsRequestSchema>;
type EvaluateRequest = z.infer<typeof evaluateRequestSchema>;

/** The topic text the person saw, rebuilt on the server so the AI never gets free text from the client. */
const topicText = (input: WordsRequest | EvaluateRequest) => {
  const { prompt, followUps } = findTopic(input.topicId)!.stages[input.proficiency];
  return { prompt, followUps: followUps.join(' ') };
};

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
  const topic = topicText(input);
  const systemInstruction = `You choose practice words for Hue, a speaking coach for people relearning a language.

${describeLearner(input.background, input.proficiency, input.targetLanguage)}

Pick exactly 4 words or short everyday phrases IN ${input.targetLanguage} that would help them answer "${topic.prompt}" and its follow-up questions: ${topic.followUps}

Rules:
1. Write every word in ${input.targetLanguage}, never in English.
2. Prefer words this person probably once knew and may have lost: home, family, food, places and everyday talk, not textbook or exam vocabulary.
3. Match their stage:
   - Fragments: common single words and fixed phrases they can drop into an answer.
   - Understanding: useful verbs and short phrases that help them build a sentence.
   - Rusty: the specific or less common words that tend to go missing in conversation.
4. If a regional variety is given, use the words people from there actually say.
5. Return ONLY a JSON array of strings.`;

  const response = await getClient().models.generateContent({
    model: MODEL,
    contents: `Choose words for: "${topic.prompt}"`,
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
    score: { type: Type.NUMBER, description: 'Score from 1 to 100, judged for this person\'s stage.' },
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
  const topic = topicText(input);
  const systemInstruction = `You are Hue, an honest and encouraging coach for people relearning a language. You are scoring a spoken answer from ${input.userName}.

${describeLearner(input.background, input.proficiency, input.targetLanguage)}

Treat ${input.userName} as someone recovering a language, not a beginner learning it for the first time. Judge them against what is realistic for their stage, not against a native speaker.

**Scoring by stage:**
- Fragments: expect single words, short phrases and switching to English. Give credit for every ${input.targetLanguage} word and phrase they bring back. A few correct phrases on topic can score 70 or more.
- Understanding: expect short sentences with pauses and some English. Reward getting a whole thought out, even when it is simple.
- Rusty: expect real conversation. Focus on missing words, long word searches and English filling the gaps.

**Rules:**
1. Stay on topic. The answer should respond to the prompt "${topic.prompt}". Answering any of the follow-up questions also counts as on topic: ${topic.followUps} If they talk about something unrelated, the Clarity score must be below 40.
2. Regional, family and informal forms are correct. Do not mark down a word, accent, pronunciation or grammar pattern that is normal in the variety they know or in everyday family speech. Only mark something wrong if a speaker of that variety would also find it wrong.
3. Switching to English for a missing word is part of relearning. Note it kindly and give the ${input.targetLanguage} word in the feedback, but do not treat it as a grammar error.
4. Score each category from 1 to 100 for this stage. Keep scores honest: an answer that says almost nothing in ${input.targetLanguage} still scores low.
5. Challenge words: check whether ${input.userName} used each of [${input.challengeWords.join(', ')}].
6. Feedback: 1 or 2 short, specific points per category, in English, plain and warm. Mention a word or phrase they recovered when you can. Address ${input.userName} by name only if it feels natural.`;

  const response = await getClient().models.generateContent({
    model: MODEL,
    contents: {
      parts: [
        { inlineData: { mimeType: GEMINI_AUDIO_TYPE[input.mimeType], data: input.audio } },
        { text: `Score this spoken answer to the prompt: "${topic.prompt}".` },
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
