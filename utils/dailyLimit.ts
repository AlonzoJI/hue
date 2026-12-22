export const DAILY_RECORDING_LIMIT = 5;

const STORAGE_KEY = 'hue-daily-recordings';

/** The UTC calendar day, such as 2026-12-21. Shared by the API and the browser so both reset together. */
export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

/** When the next UTC day starts, for telling people when recordings open again. */
export const nextUtcMidnight = (date = new Date()) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1));

// The browser keeps a copy of the count so people see the limit before they record.
// The API is the real check; its answer overwrites this copy.

const readUsedToday = (): number => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved?.day === utcDay() && Number.isInteger(saved.count)) {
      return Math.min(Math.max(saved.count, 0), DAILY_RECORDING_LIMIT);
    }
  } catch {
    // A broken value counts as a fresh day.
  }
  return 0;
};

const writeUsedToday = (count: number) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ day: utcDay(), count }));
};

export const getRecordingsLeftToday = () => DAILY_RECORDING_LIMIT - readUsedToday();

/** Call after a recording was scored. `remaining` is the API's count when it sent one. */
export const noteScoredRecording = (remaining?: number) => {
  const used = typeof remaining === 'number'
    ? DAILY_RECORDING_LIMIT - remaining
    : readUsedToday() + 1;
  writeUsedToday(Math.min(Math.max(used, 0), DAILY_RECORDING_LIMIT));
};

/** Call when the API says today's recordings are used up. */
export const noteLimitReached = () => writeUsedToday(DAILY_RECORDING_LIMIT);
