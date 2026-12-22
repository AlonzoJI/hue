import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Recording } from '../types';

// "Download all your data": one JSON file with everything on this device and, when signed in,
// everything saved in the account. It never holds tokens or keys: only the settings named below
// are read from this browser, and the account part is table rows.

export const DEVICE_SETTING_KEYS = ['hue-username', 'hue-language', 'hue-proficiency', 'hue-background', 'hue-settings-at'] as const;
const PAGE_SIZE = 1000;

/** hue-data-2026-12-22.json, by the date where the person is. */
export const exportFileName = (date = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `hue-data-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
};

/** The learner settings saved in this browser. The background is stored as JSON and shown as such. */
export const readDeviceSettings = (storage: Pick<Storage, 'getItem'>) => {
  const settings: Record<string, unknown> = {};
  for (const key of DEVICE_SETTING_KEYS) {
    const value = storage.getItem(key);
    if (value === null) continue;
    if (key === 'hue-background') {
      try {
        settings[key] = JSON.parse(value);
      } catch {
        settings[key] = value;
      }
    } else {
      settings[key] = value;
    }
  }
  return settings;
};

const timestamp = z.string().min(1);

const rowSchemas = {
  profiles: z.looseObject({
    user_id: z.string(),
    sync_text: z.boolean(),
    language: z.string().nullable(),
    stage: z.string().nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  }),
  sessions: z.looseObject({
    user_id: z.string(),
    client_id: z.string(),
    recorded_at: timestamp,
    language: z.string(),
    stage: z.string(),
    overall_score: z.number(),
    grammar_score: z.number(),
    pronunciation_score: z.number(),
    fluency_score: z.number(),
    vocabulary_score: z.number(),
    clarity_score: z.number(),
    challenge_words: z.array(z.object({ word: z.string(), used: z.boolean() })),
    strip_lengths: z.array(z.number()),
    strip_lost: z.array(z.boolean()),
  }),
  session_texts: z.looseObject({
    user_id: z.string(),
    client_id: z.string(),
    transcription: z.string(),
    details: z.record(z.string(), z.unknown()),
    updated_at: timestamp,
  }),
  words: z.looseObject({
    user_id: z.string(),
    language: z.string(),
    word_key: z.string(),
    word: z.string(),
    meaning: z.string(),
    first_lost_at: timestamp,
    updated_at: timestamp,
  }),
  word_recalls: z.looseObject({
    user_id: z.string(),
    language: z.string(),
    word_key: z.string(),
    session_client_id: z.string(),
    kind: z.enum(['lost', 'used']),
    at: timestamp,
  }),
};

type CloudTable = keyof typeof rowSchemas;
export type CloudRows = { [Table in CloudTable]: z.infer<(typeof rowSchemas)[Table]>[] };

// Each table is read in a stable order (its key), so paging neither skips nor repeats rows.
const TABLE_ORDER: Record<CloudTable, string[]> = {
  profiles: ['user_id'],
  sessions: ['client_id'],
  session_texts: ['client_id'],
  words: ['language', 'word_key'],
  word_recalls: ['language', 'word_key', 'session_client_id', 'kind'],
};

/** Every row of one table for this account, a page at a time. */
export const fetchAllRows = async (
  fetchPage: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
  pageSize = PAGE_SIZE,
): Promise<unknown[]> => {
  const rows: unknown[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
};

/** Keeps the rows that have the expected shape and belong to this account; counts the rest. */
export const validateRows = <Table extends CloudTable>(table: Table, rows: unknown[], userId: string) => {
  const valid: CloudRows[Table] = [];
  let skipped = 0;
  for (const row of rows) {
    const parsed = rowSchemas[table].safeParse(row);
    if (parsed.success && parsed.data.user_id === userId) valid.push(parsed.data as CloudRows[Table][number]);
    else skipped += 1;
  }
  return { valid, skipped };
};

/** Everything saved in the account, checked row by row. */
export const fetchCloudData = async (client: SupabaseClient, userId: string, pageSize = PAGE_SIZE) => {
  const tables = Object.keys(rowSchemas) as CloudTable[];
  const results = await Promise.all(tables.map(async table => {
    const rows = await fetchAllRows((from, to) => {
      let query = client.from(table).select('*').eq('user_id', userId);
      for (const column of TABLE_ORDER[table]) query = query.order(column, { ascending: true });
      return query.range(from, to);
    }, pageSize);
    return [table, validateRows(table, rows, userId)] as const;
  }));
  const rows = Object.fromEntries(results.map(([table, result]) => [table, result.valid])) as CloudRows;
  const skippedRows = results.reduce((sum, [, result]) => sum + result.skipped, 0);
  return { rows, skippedRows };
};

export interface ExportInput {
  /** Every session on this device for whoever is using Hue, with transcripts. */
  sessions: Recording[];
  storage: Pick<Storage, 'getItem'>;
  /** Set when signed in. */
  account?: { client: SupabaseClient; userId: string; email: string | null };
  now?: Date;
}

export const buildExport = async ({ sessions, storage, account, now = new Date() }: ExportInput) => {
  const cloud = account ? await fetchCloudData(account.client, account.userId) : null;
  return {
    app: 'Hue',
    exportedAt: now.toISOString(),
    device: {
      note: 'Everything saved in this browser.',
      settings: readDeviceSettings(storage),
      sessions,
    },
    account: account && cloud
      ? {
        note: 'Everything saved in your account.',
        userId: account.userId,
        email: account.email,
        ...cloud.rows,
        ...(cloud.skippedRows > 0 ? { rowsLeftOut: cloud.skippedRows } : {}),
      }
      : null,
  };
};

export type HueExport = Awaited<ReturnType<typeof buildExport>>;

/** The file as a Blob, ready to save. */
export const exportBlob = (data: HueExport) =>
  new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });

/** Saves the file through the browser's normal download. */
export const saveFile = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
