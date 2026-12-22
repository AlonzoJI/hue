import { supabase } from '../lib/supabase';
import { onAccountGone } from './lifecycle';
import { forgetCachedTextSync, loadTextSync, saveTextSync } from './textSyncSetting';
import type { Owner } from './types';

/** Whether this account has chosen to sync transcripts, quotes, written feedback and example sentences. */
export const getTextSync = async (owner: Owner): Promise<boolean> => {
  if (!owner || !supabase) return false;
  return loadTextSync(supabase, owner);
};

/**
 * Turns the transcript setting on or off. Off deletes every synced transcript, quote, written
 * feedback and example sentence from the account; the copies on this device stay.
 */
export const setTextSync = async (userId: string, on: boolean): Promise<void> => {
  if (!supabase) throw new Error('Accounts are not set up.');
  await saveTextSync(supabase, userId, on);
};

onAccountGone(async userId => forgetCachedTextSync(userId));
