import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Only the project address and the publishable key reach the browser. The secret key lives in
// server code (api/ and server/) and is never read here.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/**
 * The browser's Supabase client, or null when accounts are not set up. Hue works fully without it.
 * PKCE sends people back with ?code= rather than tokens after #, which keeps hash routes working.
 */
export const supabase: SupabaseClient | null = url && publishableKey
  ? createClient(url, publishableKey, {
    auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
  })
  : null;
