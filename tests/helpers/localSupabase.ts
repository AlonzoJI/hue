// Test helpers for the local Supabase in Docker. They refuse to run against anything else.
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const read = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Run: npm run db:start && node scripts/local-env.mjs`);
  return value;
};

export const localUrl = () => {
  const url = read('SUPABASE_URL');
  const { hostname } = new URL(url);
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    throw new Error('Tests only run against the local Supabase. SUPABASE_URL points somewhere else.');
  }
  return url;
};

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Server-side client with the local secret key. Skips row level security. */
export const adminClient = () => createClient(localUrl(), read('SUPABASE_SECRET_KEY'), noSession);

/** What a browser gets: the publishable key and nobody signed in. */
export const anonClient = () => createClient(localUrl(), read('VITE_SUPABASE_PUBLISHABLE_KEY'), noSession);

export interface TestAccount {
  id: string;
  email: string;
  client: SupabaseClient;
}

/** A new confirmed account, signed in through the publishable key like a real browser. */
export const createAccount = async (label: string): Promise<TestAccount> => {
  const email = `${label}-${randomUUID()}@hue.test`;
  const password = randomUUID();
  const { data, error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error('Could not create a test account.');
  const client = anonClient();
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, email, client };
};

export const deleteAccount = async (account: TestAccount) => {
  await adminClient().auth.admin.deleteUser(account.id);
};
