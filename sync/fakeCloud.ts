import type { Cloud, CloudSnapshot, RecallRow, SessionRow, TextRow, WordRow } from './types';

// An in-memory cloud for unit tests. It keeps the same keys and word merge rule as the database,
// counts the rows each call sent, and can be told to fail the next calls like a dropped connection.

export const fakeCloud = () => {
  const sessions = new Map<string, SessionRow>();
  const words = new Map<string, WordRow>();
  const recalls = new Map<string, RecallRow>();
  const texts = new Map<string, TextRow>();
  const sent = { sessions: 0, words: 0, recalls: 0, texts: 0 };
  let failures = 0;

  const maybeFail = () => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('Failed to fetch');
    }
  };
  const wordKey = (row: { user_id: string; language: string; word_key: string }) => `${row.user_id}|${row.language}|${row.word_key}`;

  const cloud: Cloud = {
    async upsertSessions(rows) {
      maybeFail();
      sent.sessions += rows.length;
      rows.forEach(row => sessions.set(`${row.user_id}|${row.client_id}`, structuredClone(row)));
    },
    async upsertWords(rows) {
      maybeFail();
      sent.words += rows.length;
      for (const row of rows) {
        const old = words.get(wordKey(row));
        if (!old) { words.set(wordKey(row), { ...row }); continue; }
        const firstLostAt = old.first_lost_at < row.first_lost_at ? old.first_lost_at : row.first_lost_at;
        words.set(wordKey(row), row.updated_at < old.updated_at
          ? { ...old, first_lost_at: firstLostAt }
          : { ...row, first_lost_at: firstLostAt });
      }
    },
    async insertRecalls(rows) {
      maybeFail();
      sent.recalls += rows.length;
      for (const row of rows) {
        if (!words.has(wordKey(row))) throw new Error('word_recalls needs its word');
        const key = `${wordKey(row)}|${row.session_client_id}|${row.kind}`;
        if (!recalls.has(key)) recalls.set(key, { ...row });
      }
    },
    async upsertTexts(rows) {
      maybeFail();
      sent.texts += rows.length;
      rows.forEach(row => texts.set(`${row.user_id}|${row.client_id}`, structuredClone(row)));
    },
    async pullAll(): Promise<CloudSnapshot> {
      maybeFail();
      return structuredClone({
        sessions: [...sessions.values()], words: [...words.values()],
        recalls: [...recalls.values()], texts: [...texts.values()],
      });
    },
    async deleteUpTo(cutoff) {
      maybeFail();
      for (const [key, row] of recalls) if (row.at <= cutoff) recalls.delete(key);
      for (const [key, row] of words) {
        if (row.updated_at > cutoff) continue;
        words.delete(key);
        for (const [recallKey, recall] of recalls) if (wordKey(recall) === key) recalls.delete(recallKey);
      }
      for (const [key, row] of sessions) {
        if (row.recorded_at > cutoff) continue;
        sessions.delete(key);
        texts.delete(key);
      }
    },
  };

  return {
    cloud,
    sessions, words, recalls, texts, sent,
    /** The next `count` calls fail. */
    failNext: (count = 1) => { failures = count; },
  };
};
