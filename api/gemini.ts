import { GoogleGenAI, Modality, Type } from '@google/genai';
import { z } from 'zod';
import { BACKGROUND_GAPS, BACKGROUND_ORIGINS, STAGES, VARIETY_MAX_LENGTH, type AIFeedback, type LocalizedTopic } from '../types.js';
import { describeLearner, VARIETY_PATTERN } from '../utils/learner.js';
import { findTopic, TOPIC_IDS } from '../prompts.js';
import { DAILY_RECORDING_LIMIT } from '../utils/dailyLimit.js';
import { SPEAK_DAILY_LIMIT, UsageLimiter, usageSettingsFromEnv, WORDS_DAILY_LIMIT } from '../server/usage.js';
import { scoreAnswer } from '../utils/scoring.js';
import { checkGaps, checkKept } from '../utils/recall.js';
import { toWav } from '../utils/wav.js';
import { fakeGeminiOn, fakeGenAI } from '../server/fakeGemini.js';
import { withCheckedPieces } from '../utils/sentencePieces.js';
import { languageCode } from '../utils/languageCodes.js';

// Checked against ai.google.dev/gemini-api/docs/models on 2026-12-21: stable, takes audio, supports structured output.
const MODEL = 'gemini-3.1-flash-lite';
// Checked against ai.google.dev/gemini-api/docs/models/gemini-3.8-flash-lite-tts on 2026-12-21. It reads
// its input word for word and finds the language by itself. Sulafat is the voice the docs call "Warm".
const SPEECH_MODEL = 'gemini-3.8-flash-lite-tts';
const SPEECH_VOICE = 'Sulafat';
export const MAX_SPEECH_CHARS = 600;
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

// The question as it is shown, read aloud. Short and limited per day, so it can't be used as a free reader.
const speakRequestSchema = z.object({
  action: z.literal('speak'),
  text: z.string().trim().min(1).max(MAX_SPEECH_CHARS),
});

const requestSchema = z.discriminatedUnion('action', [wordsRequestSchema, evaluateRequestSchema, speakRequestSchema]);

type WordsRequest = z.infer<typeof wordsRequestSchema>;
type EvaluateRequest = z.infer<typeof evaluateRequestSchema>;
type SpeakRequest = z.infer<typeof speakRequestSchema>;

/** The English topic text, looked up on the server from the fixed topic list so the AI never gets free text from the client. */
const englishTopic = (input: WordsRequest | EvaluateRequest) => findTopic(input.topicId)!.stages[input.proficiency];

const topicText = (input: WordsRequest | EvaluateRequest) => {
  const { prompt, followUps } = englishTopic(input);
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
  languageMix: z.object({
    targetLanguageWords: z.number().min(0),
    otherWords: z.number().min(0),
  }),
  onTopic: z.boolean(),
  // A bad or missing list drops to empty instead of failing the whole score.
  kept: z.array(z.object({
    quote: z.string().trim().min(1).max(200),
    note: z.string().trim().min(1).max(200),
  })).catch([]),
  gaps: z.array(z.object({
    said: z.string().trim().min(1).max(100),
    word: z.string().trim().min(1).max(60),
    meaning: z.string().trim().min(1).max(80),
    example: z.string().trim().min(1).max(300),
    // Checked in full by checkPieces below. Bad pieces are dropped there without losing the gap.
    pieces: z.unknown().optional(),
  })).catch([]),
});

class PublicError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (status: number, body: unknown) => Response.json(body, { status });

// Daily limits per visitor. Counted in the database by a salted IP hash, or in memory when it is down.
const usage = new UsageLimiter(usageSettingsFromEnv());

const clientIp = (request: Request) =>
  request.headers.get('x-real-ip')
  ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  ?? 'unknown';

let client: GoogleGenAI | null = null;
const getClient = () => {
  if (fakeGeminiOn()) return fakeGenAI as unknown as GoogleGenAI;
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

const localizedTopicSchema = (followUpCount: number) => z.object({
  prompt: z.string().trim().min(1).max(400),
  followUps: z.array(z.string().trim().min(1).max(300)).length(followUpCount),
  words: z.array(z.object({
    word: z.string().trim().min(1).max(40),
    meaning: z.string().trim().min(1).max(80),
  })).min(1).max(8), // Extra words are dropped below rather than failing the whole reply.
});

const getLocalizedTopic = async (input: WordsRequest): Promise<LocalizedTopic> => {
  const english = englishTopic(input);
  const variety = input.background.variety ? `${input.background.variety} ${input.targetLanguage}` : input.targetLanguage;
  const systemInstruction = `You prepare today's speaking question for Hue, a speaking coach for people relearning a language.

${describeLearner(input.background, input.proficiency, input.targetLanguage)}

**Task 1: translate.** Write the question and each follow-up question in ${variety}, keeping the meaning and the friendly, everyday tone. Use words people from there actually say. Keep the same number of follow-up questions, in the same order. Match their stage:
- Fragments: short, simple sentences.
- Understanding: plain, natural sentences.
- Rusty: natural sentences as a friend would say them.

**Task 2: choose 4 practice words.** Pick 4 words or short everyday phrases in ${variety} that would help them answer. Prefer words this person probably once knew and may have lost: home, family, food, places and everyday talk, not textbook vocabulary. For each, give a short English meaning of 1 to 4 words.
- Fragments: common single words and fixed phrases they can drop into an answer.
- Understanding: useful verbs and short phrases that help build a sentence.
- Rusty: the specific or less common words that tend to go missing in conversation.

Return JSON only.`;

  const response = await getClient().models.generateContent({
    model: MODEL,
    contents: JSON.stringify({ question: english.prompt, followUps: english.followUps }),
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          prompt: { type: Type.STRING, description: `The question in ${input.targetLanguage}.` },
          followUps: { type: Type.ARRAY, items: { type: Type.STRING }, description: `Each follow-up question in ${input.targetLanguage}, same order.` },
          words: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                word: { type: Type.STRING, description: `The word or phrase in ${input.targetLanguage}.` },
                meaning: { type: Type.STRING, description: 'A short English meaning.' },
              },
              required: ['word', 'meaning'],
            },
          },
        },
        required: ['prompt', 'followUps', 'words'],
      },
    },
  });

  const parsed = localizedTopicSchema(english.followUps.length).parse(JSON.parse(response.text ?? ''));
  return { ...parsed, words: parsed.words.slice(0, 4) };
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
    languageMix: {
      type: Type.OBJECT,
      description: 'Word counts from the transcription.',
      properties: {
        targetLanguageWords: { type: Type.INTEGER, description: 'How many words were in the target language.' },
        otherWords: { type: Type.INTEGER, description: 'How many words were in any other language.' },
      },
      required: ['targetLanguageWords', 'otherWords'],
    },
    onTopic: { type: Type.BOOLEAN, description: 'True if the answer responds to the question or any follow-up question.' },
    kept: {
      type: Type.ARRAY,
      description: '1 to 3 specific things they still have.',
      items: {
        type: Type.OBJECT,
        properties: {
          quote: { type: Type.STRING, description: 'Their exact words, copied from the transcription.' },
          note: { type: Type.STRING, description: 'In plain English, what this shows they still have.' },
        },
        required: ['quote', 'note'],
      },
    },
    gaps: {
      type: Type.ARRAY,
      description: 'Up to 5 words they reached for and could not find. Empty if none.',
      items: {
        type: Type.OBJECT,
        properties: {
          said: { type: Type.STRING, description: 'What they said instead, copied exactly from the transcription.' },
          word: { type: Type.STRING, description: 'The word they were looking for, in the target language.' },
          meaning: { type: Type.STRING, description: 'A short English meaning, 1 to 4 words.' },
          example: { type: Type.STRING, description: 'Their own sentence from the transcription with the right word in place.' },
          pieces: {
            type: Type.ARRAY,
            description: 'The example split into pieces, in order. Joined together, their text is exactly the example.',
            items: {
              type: Type.OBJECT,
              properties: {
                text: { type: Type.STRING, description: 'The piece exactly as it appears in the example, with the space or punctuation after it.' },
                meaning: { type: Type.STRING, description: 'A short English meaning, 1 to 5 words.' },
                note: { type: Type.STRING, description: 'In plain English, what this piece does in the sentence. One short sentence.' },
              },
              required: ['text', 'meaning', 'note'],
            },
          },
        },
        required: ['said', 'word', 'meaning', 'example', 'pieces'],
      },
    },
  },
  required: ['transcription', 'feedback', 'languageMix', 'onTopic', 'kept', 'gaps'],
};

/** The counts the scores were built from, returned so the app can save them with the session. */
export interface EvaluationCounts {
  targetWords: number;
  otherWords: number;
  onTopic: boolean;
}

const evaluate = async (input: EvaluateRequest): Promise<{ transcription: string; feedback: AIFeedback; counts: EvaluationCounts }> => {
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
3. Switching to another language for a missing word is part of relearning. Note it kindly and give the ${input.targetLanguage} word in the feedback, but do not treat it as a grammar error.
4. Score each category from 1 to 100 for this stage, judging only the ${input.targetLanguage} they used. Do not lower any score because they mixed in another language. The app adjusts scores for the language mix itself, so lowering them here would count it twice.
5. Language mix: count the words in the transcription that are ${input.targetLanguage} and the words in any other language. Names of people and places do not count either way.
6. onTopic: true if they answered the question or any follow-up question, false if they talked about something unrelated.
7. Challenge words: check whether ${input.userName} used each of [${input.challengeWords.join(', ')}].
8. kept: 1 to 3 specific things they still have, such as a verb form, an expression, a family word or a sentence pattern. Copy each quote exactly from the transcription, in their own words. The note says in plain English what it shows, for example "the past tense for things you used to do". No general praise.
9. gaps: up to 5 words they reached for and couldn't find. A gap is only one of these: a word they said in another language, a word they described or talked around, or a word they made up. A grammar slip is not a gap. A word they simply didn't use is not a gap. For each gap: said is what they said instead, copied exactly from the transcription; word is the ${input.targetLanguage} word they were looking for, as people from their variety say it; meaning is a short English meaning; example is their own sentence from the transcription with the right word in place and the rest unchanged. If there are no gaps, return an empty list.
10. pieces: for each gap, split its example into pieces so ${input.userName} can tap a piece and see what it does. A piece is one word, or a few words that only make sense together. The word they were looking for is always its own piece. Copy each piece's text exactly from the example, keeping the space or punctuation that follows it, so the pieces joined together give back the example exactly, character for character. meaning is a short English meaning of the piece. note says in plain English what the piece does in this sentence, such as "shows this happened more than once"; for the word they were looking for, say how people from their variety use it. Keep notes short and leave a note empty rather than state the obvious.
11. Feedback: 1 or 2 short, specific points per category, in English, plain and warm. Mention a word or phrase they recovered when you can. Address ${input.userName} by name only if it feels natural.`;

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
  const { skills, overall, targetShare } = scoreAnswer(
    {
      grammar: grammar.score,
      pronunciation: pronunciation.score,
      fluency: fluency.score,
      vocabulary: vocabulary.score,
      clarity: clarity.score,
    },
    parsed.languageMix.targetLanguageWords,
    parsed.languageMix.otherWords,
    parsed.onTopic,
  );

  return {
    transcription: parsed.transcription,
    feedback: {
      grammar: { score: skills.grammar, feedback: grammar.feedback },
      pronunciation: { score: skills.pronunciation, feedback: pronunciation.feedback },
      fluency: { score: skills.fluency, feedback: fluency.feedback },
      vocabulary: { score: skills.vocabulary, feedback: vocabulary.feedback },
      clarity: { score: skills.clarity, feedback: clarity.feedback },
      overallScore: overall,
      challengeWordsUsed,
      targetShare,
      kept: checkKept(parsed.kept, parsed.transcription),
      gaps: checkGaps(parsed.gaps.map(gap => withCheckedPieces(gap, languageCode(input.targetLanguage))), parsed.transcription),
    },
    counts: {
      targetWords: Math.max(0, Math.round(parsed.languageMix.targetLanguageWords)),
      otherWords: Math.max(0, Math.round(parsed.languageMix.otherWords)),
      onTopic: parsed.onTopic,
    },
  };
};

/** The question read aloud by Gemini, as a WAV file in base64. */
const speak = async (input: SpeakRequest): Promise<{ audio: string; mimeType: 'audio/wav' }> => {
  const response = await getClient().models.generateContent({
    model: SPEECH_MODEL,
    contents: [{ parts: [{ text: input.text }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: SPEECH_VOICE } } },
    },
  });
  const part = response.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data);
  const data = part?.inlineData?.data;
  if (!data) throw new Error('No audio in the speech response.');
  const wav = toWav(new Uint8Array(Buffer.from(data, 'base64')), part.inlineData?.mimeType ?? '');
  return { audio: Buffer.from(wav).toString('base64'), mimeType: 'audio/wav' };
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
      const ip = clientIp(request);

      if (input.action === 'words') {
        // Every accepted request counts, since each one calls Gemini.
        if (await usage.take(ip, 'words') === null) {
          return json(429, { error: `That's all ${WORDS_DAILY_LIMIT} question requests for today. The English question still works.` });
        }
        return json(200, await getLocalizedTopic(input));
      }

      if (input.action === 'speak') {
        const listen = await usage.take(ip, 'speak');
        if (listen === null) {
          return json(429, { error: `That's all ${SPEAK_DAILY_LIMIT} listens for today.` });
        }
        try {
          return json(200, await speak(input));
        } catch (error) {
          // A failed read never uses up a listen.
          await listen.giveBack();
          throw error;
        }
      }

      const recording = await usage.take(ip, 'score');
      if (recording === null) {
        return json(429, {
          error: `You've used all ${DAILY_RECORDING_LIMIT} scored recordings for today. More open at midnight UTC.`,
          remaining: 0,
        });
      }
      try {
        return json(200, { ...(await evaluate(input)), remaining: recording.remaining });
      } catch (error) {
        // A failed evaluation never uses up a recording.
        await recording.giveBack();
        throw error;
      }
    } catch (error) {
      if (error instanceof PublicError) return json(error.status, { error: error.message });
      console.error('Gemini request failed:', error instanceof Error ? error.message : error);
      return json(502, { error: 'The coach could not respond. Please try again.' });
    }
  },
};
