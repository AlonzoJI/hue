import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { emitTextSyncChanged } from './lifecycle';

// The transcript setting: whether an account syncs transcripts, quotes, written feedback and
// example sentences. Off unless the person turns it on. Kept in profiles.sync_text, with a copy
// per account in this browser so it can be read offline. Takes the client as an argument so it
// runs in tests too; account/textSync.ts passes the browser's client.

const cacheKey = (userId: string) => `hue-text-sync:${userId}`;
const profileSchema = z.object({ sync_text: z.boolean() }).nullable();

export const readCachedTextSync = (userId: string): boolean | null => {
  try {
    const saved = localStorage.getItem(cacheKey(userId));
    return saved === 'on' ? true : saved === 'off' ? false : null;
  } catch {
    return null;
  }
};

const writeCached = (userId: string, on: boolean) => {
  try {
    localStorage.setItem(cacheKey(userId), on ? 'on' : 'off');
  } catch {
    // Blocked storage only means the setting is read from the account next time.
  }
};

export const forgetCachedTextSync = (userId: string) => {
  try {
    localStorage.removeItem(cacheKey(userId));
  } catch {
    // Nothing to clear.
  }
};

/** Reads the setting from the account. Throws when the account can't be reached. */
export const readTextSync = async (client: SupabaseClient, userId: string): Promise<boolean> => {
  const { data, error } = await client.from('profiles').select('sync_text').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return profileSchema.parse(data)?.sync_text ?? false;
};

/** The setting from the account, or this browser's copy when the account can't be reached. Off when unknown. */
export const loadTextSync = async (client: SupabaseClient, userId: string): Promise<boolean> => {
  try {
    const on = await readTextSync(client, userId);
    writeCached(userId, on);
    return on;
  } catch {
    return readCachedTextSync(userId) ?? false;
  }
};

/** How many synced texts the account still holds. */
export const countSyncedTexts = async (client: SupabaseClient, userId: string): Promise<number> => {
  const { count, error } = await client
    .from('session_texts')
    .select('client_id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) throw error;
  return count ?? 0;
};

/**
 * Turns the setting on or off, creating the profile if needed.
 * Turning it off deletes every synced text (the database does it in the same step); this then
 * checks that none are left. Throws if the change could not be saved or confirmed.
 */
export const saveTextSync = async (client: SupabaseClient, userId: string, on: boolean): Promise<void> => {
  const { error } = await client.from('profiles').upsert({ user_id: userId, sync_text: on }, { onConflict: 'user_id' });
  if (error) throw error;

  if (!on && await countSyncedTexts(client, userId) > 0) {
    const removed = await client.from('session_texts').delete().eq('user_id', userId);
    if (removed.error) throw removed.error;
    if (await countSyncedTexts(client, userId) > 0) throw new Error('Some synced transcripts are still in the account.');
  }

  writeCached(userId, on);
  emitTextSyncChanged(userId, on);
};
