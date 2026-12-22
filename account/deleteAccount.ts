import { supabase } from '../lib/supabase';
import { runAccountGone } from './lifecycle';

// Deleting the account: the server removes the account and every row saved in it, then this
// browser forgets the account's data and the learner settings, and opens a fresh app.

export const LEARNER_KEYS = ['hue-username', 'hue-language', 'hue-background', 'hue-proficiency', 'hue-settings-at'] as const;

export class DeleteAccountError extends Error {}

const readError = async (response: Response) => {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') return body.error;
  return 'Your account could not be deleted just now. Please try again.';
};

/** Deletes the signed-in account. Resolves only when it is gone; the page then reloads. */
export const deleteAccount = async (): Promise<void> => {
  if (!supabase) throw new DeleteAccountError('Accounts are not set up.');
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) throw new DeleteAccountError('Sign in again to delete your account.');

  let response: Response;
  try {
    response = await fetch('/api/account', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
  } catch {
    throw new DeleteAccountError('Could not reach Hue. Check your connection and try again.');
  }
  if (response.status !== 204) throw new DeleteAccountError(await readError(response));

  // The account is gone now. Clean up this browser even if one step fails.
  const userId = session.user.id;
  await runAccountGone(userId).catch(() => {});
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  for (const key of LEARNER_KEYS) localStorage.removeItem(key);
  window.location.replace('/#/practice');
  window.location.reload();
};
