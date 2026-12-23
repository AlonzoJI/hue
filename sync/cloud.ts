import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Cloud, CloudSnapshot, RecallRow, SessionRow, TextRow, WordRow } from './types';

// The account's rows in Supabase. Everything read back is checked with zod before it is trusted.

/** Rows per request. Pages continue until one comes back empty, so a lower server cap still reads everything. */
const PAGE = 1000;

const time = z.string().refine(value => !Number.isNaN(Date.parse(value))).transform(value => new Date(value).toISOString());
const smallScore = z.number().int().min(0).max(100);
const nullableNumber = z.number().nullable();

const sessionSchema = z.object({
  user_id: z.string(),
  client_id: z.string().min(1).max(64),
  recorded_at: time,
  language: z.string().min(1).max(40),
  stage: z.string(),
  topic_id: z.string().nullable(),
  prompt_en: z.string().nullable(),
  overall_score: smallScore,
  grammar_score: smallScore,
  pronunciation_score: smallScore,
  fluency_score: smallScore,
  vocabulary_score: smallScore,
  clarity_score: smallScore,
  target_share: smallScore.nullable(),
  duration_seconds: nullableNumber,
  target_words: z.number().int().nullable(),
  other_words: z.number().int().nullable(),
  target_wpm: nullableNumber,
  on_topic: z.boolean().nullable(),
  scoring_version: z.number().int().nullable(),
  challenge_words: z.array(z.object({ word: z.string(), used: z.boolean() })).catch([]),
  strip_lengths: z.array(z.number().int().min(0)),
  strip_lost: z.array(z.boolean()),
}).refine(row => row.strip_lengths.length === row.strip_lost.length);

const wordSchema = z.object({
  user_id: z.string(),
  language: z.string(),
  word_key: z.string(),
  word: z.string(),
  meaning: z.string(),
  first_lost_at: time,
  updated_at: time,
});

const recallSchema = z.object({
  user_id: z.string(),
  language: z.string(),
  word_key: z.string(),
  session_client_id: z.string(),
  kind: z.enum(['lost', 'used']),
  at: time,
});

export const textSchema = z.object({
  user_id: z.string(),
  client_id: z.string(),
  transcription: z.string(),
  details: z.object({
    skills: z.object({
      grammar: z.string().catch(''),
      pronunciation: z.string().catch(''),
      fluency: z.string().catch(''),
      vocabulary: z.string().catch(''),
      clarity: z.string().catch(''),
    }).catch({ grammar: '', pronunciation: '', fluency: '', vocabulary: '', clarity: '' }),
    kept: z.array(z.object({ quote: z.string(), note: z.string() })).catch([]),
    // Pieces are checked again when the session is rebuilt (checkPieces), so any shape is let through here.
    gaps: z.array(z.object({ word: z.string(), said: z.string(), example: z.string(), pieces: z.unknown().optional() })).catch([]),
    practice: z.array(z.object({ word: z.string(), feedback: z.string() })).catch([]),
  }),
});

const SESSION_COLUMNS = 'user_id,client_id,recorded_at,language,stage,topic_id,prompt_en,overall_score,grammar_score,'
  + 'pronunciation_score,fluency_score,vocabulary_score,clarity_score,target_share,duration_seconds,target_words,'
  + 'other_words,target_wpm,on_topic,scoring_version,challenge_words,strip_lengths,strip_lost';

const fail = (what: string, error: { message: string; code?: string }) => {
  const err = new Error(`${what}: ${error.message}`);
  (err as Error & { code?: string }).code = error.code;
  return err;
};

export const supabaseCloud = (client: SupabaseClient, userId: string): Cloud => {
  /**
   * The browser's sign-in can change under a running sync (another person signs in, another tab signs
   * out). Every call checks first, so one person's sync never reads or writes under another's sign-in,
   * and an empty read is never mistaken for "deleted elsewhere".
   */
  const ensureOwner = async () => {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== userId) throw new Error('This browser is no longer signed in as this account.');
  };

  /** Every row of a table for this account, page by page, in key order. */
  // The project's tsconfig is not strict, where zod marks every field optional in its output types.
  // The schemas check every field at run time, so the parsed rows are typed by the row interfaces.
  const readAll = async <T>(table: string, columns: string, order: string[], schema: z.ZodType): Promise<T[]> => {
    const rows: T[] = [];
    for (let from = 0; ; ) {
      let query = client.from(table).select(columns).eq('user_id', userId);
      for (const column of order) query = query.order(column, { ascending: true });
      const { data, error } = await query.range(from, from + PAGE - 1);
      if (error) throw fail(`Reading ${table}`, error);
      const page = z.array(schema).parse(data) as T[];
      if (page.length === 0) return rows;
      rows.push(...page);
      from += page.length;
    }
  };

  return {
    async upsertSessions(rows: SessionRow[]) {
      await ensureOwner();
      const { error } = await client.from('sessions').upsert(rows, { onConflict: 'user_id,client_id' });
      if (error) throw fail('Saving sessions', error);
    },
    async upsertWords(rows: WordRow[]) {
      await ensureOwner();
      const { error } = await client.from('words').upsert(rows, { onConflict: 'user_id,language,word_key' });
      if (error) throw fail('Saving words', error);
    },
    async insertRecalls(rows: RecallRow[]) {
      await ensureOwner();
      const { error } = await client.from('word_recalls').upsert(rows, {
        onConflict: 'user_id,language,word_key,session_client_id,kind',
        ignoreDuplicates: true,
      });
      if (error) throw fail('Saving word history', error);
    },
    async upsertTexts(rows: TextRow[]) {
      await ensureOwner();
      const { error } = await client.from('session_texts').upsert(rows, { onConflict: 'user_id,client_id' });
      if (error) throw fail('Saving transcripts', error);
    },
    async pullAll(): Promise<CloudSnapshot> {
      await ensureOwner();
      const [sessions, words, recalls, texts] = await Promise.all([
        readAll<SessionRow>('sessions', SESSION_COLUMNS, ['client_id'], sessionSchema),
        readAll<WordRow>('words', 'user_id,language,word_key,word,meaning,first_lost_at,updated_at', ['language', 'word_key'], wordSchema),
        readAll<RecallRow>('word_recalls', 'user_id,language,word_key,session_client_id,kind,at',
          ['language', 'word_key', 'session_client_id', 'kind'], recallSchema),
        readAll<TextRow>('session_texts', 'user_id,client_id,transcription,details', ['client_id'], textSchema),
      ]);
      // Checked again after reading: rows read under someone else's sign-in would all be missing.
      await ensureOwner();
      return { sessions, words, recalls, texts };
    },
    async deleteUpTo(cutoff: string) {
      await ensureOwner();
      // One transaction on the server, which also refuses unless the caller is this account.
      const { error } = await client.rpc('clear_history', { p_user_id: userId, p_cutoff: cutoff });
      if (error) throw fail('Clearing history', error);
    },
  };
};
