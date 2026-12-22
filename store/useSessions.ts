import { useCallback, useEffect, useState } from 'react';
import type { Recording } from '../types';
import type { Account } from '../account/types';
import { ownerOf } from '../account/types';
import { clearAllRecordingsFromDB, getRecordingsFromDB, initDB, saveRecordingToDB } from '../services/db';
import { normalizeStage } from '../utils/learner';
import { newestFirst } from '../utils/sessions';

// Owned by the sync work. This first version keeps today's behaviour: one store in this browser.

export interface SessionsApi {
  /** False until the sessions for the current owner have loaded. */
  ready: boolean;
  /** Newest first. */
  sessions: Recording[];
  /** Saves on the device first. */
  addSession: (recording: Recording) => Promise<void>;
  /** Deletes every session for the current owner. */
  clearSessions: () => Promise<void>;
}

export const useSessions = (account: Account): SessionsApi => {
  const owner = ownerOf(account);
  const [ready, setReady] = useState(false);
  const [sessions, setSessions] = useState<Recording[]>([]);

  useEffect(() => {
    if (owner === undefined) return;
    let cancelled = false;
    (async () => {
      try {
        await initDB();
        const recordings = await getRecordingsFromDB();
        // Recordings saved before the relearner stages keep opening, with their old level mapped.
        const migrated = recordings.map(rec => ({ ...rec, proficiencyLevel: normalizeStage(rec.proficiencyLevel) }));
        if (!cancelled) setSessions(newestFirst(migrated));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [owner]);

  const addSession = useCallback(async (recording: Recording) => {
    await saveRecordingToDB(recording);
    setSessions(prev => [recording, ...prev]);
  }, []);

  const clearSessions = useCallback(async () => {
    await clearAllRecordingsFromDB();
    setSessions([]);
  }, []);

  return { ready, sessions, addSession, clearSessions };
};
