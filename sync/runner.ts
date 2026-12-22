import { syncOnce } from './engine';
import type { Cloud, OwnerStore } from './types';

// Runs syncs for an account: one at a time, again if asked while one was running, and with a
// growing wait before retrying after a failure.

export interface RunnerDeps {
  storeFor: (userId: string) => OwnerStore;
  /** Null when there is no cloud or the signed-in person is not this user. */
  cloudFor: (userId: string) => Promise<Cloud | null>;
  textSyncFor: (userId: string) => Promise<boolean>;
  /** Called after a sync finished, well or not. */
  onDone: (userId: string, result: { ok: boolean; error?: unknown }) => void;
  /** First wait before a retry. Doubles each time, up to five minutes. */
  baseDelayMs?: number;
}

const MAX_DELAY_MS = 5 * 60_000;

type LockManagerLike = { request: <T>(name: string, callback: () => Promise<T>) => Promise<T> };

const withLock = <T>(name: string, work: () => Promise<T>): Promise<T> => {
  const locks = (globalThis.navigator as { locks?: LockManagerLike } | undefined)?.locks;
  // Across tabs of this browser, too, when the browser has Web Locks.
  return locks ? locks.request(name, work) : work();
};

export const createRunner = (deps: RunnerDeps) => {
  const running = new Map<string, Promise<boolean>>();
  const rerun = new Set<string>();
  const failures = new Map<string, number>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const stopped = new Set<string>();
  const base = deps.baseDelayMs ?? 5_000;

  const once = async (userId: string): Promise<boolean> => {
    try {
      const cloud = await deps.cloudFor(userId);
      if (!cloud || stopped.has(userId)) return false;
      await withLock(`hue-sync:${userId}`, async () => {
        if (stopped.has(userId)) return;
        await syncOnce(deps.storeFor(userId), cloud, userId, await deps.textSyncFor(userId));
      });
      failures.delete(userId);
      clearTimeout(retryTimers.get(userId));
      deps.onDone(userId, { ok: true });
      return true;
    } catch (error) {
      const count = (failures.get(userId) ?? 0) + 1;
      failures.set(userId, count);
      deps.onDone(userId, { ok: false, error });
      scheduleRetry(userId, Math.min(MAX_DELAY_MS, base * 2 ** (count - 1)));
      return false;
    }
  };

  const scheduleRetry = (userId: string, delay: number) => {
    if (stopped.has(userId)) return;
    clearTimeout(retryTimers.get(userId));
    retryTimers.set(userId, setTimeout(() => { retryTimers.delete(userId); void sync(userId); }, delay));
  };

  /** Syncs now, or right after the sync already running. Resolves true when everything went through. */
  const sync = (userId: string): Promise<boolean> => {
    if (stopped.has(userId)) return Promise.resolve(false);
    const current = running.get(userId);
    if (current) {
      rerun.add(userId);
      return current;
    }
    clearTimeout(retryTimers.get(userId));
    const job = (async () => {
      let ok = await once(userId);
      while (rerun.has(userId) && !stopped.has(userId)) {
        rerun.delete(userId);
        ok = await once(userId);
      }
      return ok;
    })().finally(() => running.delete(userId));
    running.set(userId, job);
    return job;
  };

  /** Stops syncing an account: no retries, and anything running finishes without writing again. */
  const stop = async (userId: string) => {
    stopped.add(userId);
    rerun.delete(userId);
    clearTimeout(retryTimers.get(userId));
    retryTimers.delete(userId);
    await running.get(userId)?.catch(() => undefined);
  };

  /** Allows syncing an account again, after it signed in again. */
  const resume = (userId: string) => { stopped.delete(userId); };

  return { sync, stop, resume, failuresFor: (userId: string) => failures.get(userId) ?? 0 };
};

export type Runner = ReturnType<typeof createRunner>;
