import { TOPICS, findTopic } from '../prompts';
import type { Recording } from '../types';

const DAY_MS = 86_400_000;
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Sessions with the newest first. Ids are ISO timestamps. */
export const newestFirst = (recordings: Recording[]) =>
  [...recordings].sort((a, b) => new Date(b.id).getTime() - new Date(a.id).getTime());

/** Days in a row with at least one session, counting back from today, or from yesterday if today has none yet. */
export const streakDays = (recordings: Recording[], now = new Date()) => {
  const days = new Set(recordings.map(rec => startOfDay(new Date(rec.id))));
  const today = startOfDay(now);
  let day = days.has(today) ? today : days.has(today - DAY_MS) ? today - DAY_MS : null;
  let streak = 0;
  while (day !== null && days.has(day)) {
    streak += 1;
    day -= DAY_MS;
  }
  return streak;
};

/** "4 days in a row", or a plain line when there is no streak. */
export const streakText = (streak: number) =>
  streak === 0 ? 'No days in a row yet' : streak === 1 ? '1 day in a row' : `${streak} days in a row`;

/**
 * The topic's short title. Newer sessions store the topic id; older ones are matched by their exact
 * English question. When neither works, the saved question itself is used.
 */
export const sessionTitle = (rec: Recording) => {
  const byId = rec.metrics?.topicId ? findTopic(rec.metrics.topicId) : undefined;
  const byPrompt = byId ?? TOPICS.find(topic => Object.values(topic.stages).some(stage => stage.prompt === rec.prompt));
  return byPrompt?.title ?? rec.prompt;
};

/** "Today", "Yesterday", "Dec 18", or "Dec 18, 2025" for another year. */
export const dayLabel = (iso: string, now = new Date()) => {
  const date = new Date(iso);
  const diff = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
};

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** "No words got away.", "One word got away.", "Two words got away." Numbers past nine stay as digits. */
export const wordsGotAway = (count: number) =>
  `${COUNT_WORDS[count] ?? count} ${count === 1 ? 'word' : 'words'} got away.`;
