import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

// DELETE /api/account deletes the signed-in person's account and everything saved in it.
// Who is deleted comes only from the verified access token, never from the request body or URL.
// Every table references auth.users with on delete cascade, so removing the user removes its rows.

const MAX_TOKEN_LENGTH = 8192;
const userIdSchema = z.uuid();

const json = (status: number, body: unknown, headers?: Record<string, string>) =>
  Response.json(body, { status, headers });

const bearerToken = (request: Request) => {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9._~+/=-]+)$/.exec(header.trim());
  const token = match?.[1];
  return token && token.length <= MAX_TOKEN_LENGTH ? token : null;
};

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'DELETE') {
      return json(405, { error: 'Use DELETE.' }, { Allow: 'DELETE' });
    }

    const url = process.env.SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    if (!url || !secretKey) {
      return json(503, { error: 'Accounts are not set up on this server.' });
    }

    const token = bearerToken(request);
    if (!token) return json(401, { error: 'Sign in again to delete your account.' });

    const admin = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    try {
      const { data, error } = await admin.auth.getUser(token);
      if (error) {
        // The auth server said no to this token. Anything else means we could not ask it.
        if (error.status && error.status >= 400 && error.status < 500) {
          return json(401, { error: 'Sign in again to delete your account.' });
        }
        throw error;
      }
      const userId = userIdSchema.safeParse(data.user?.id);
      if (!userId.success) return json(401, { error: 'Sign in again to delete your account.' });

      const deleted = await admin.auth.admin.deleteUser(userId.data);
      if (deleted.error) throw deleted.error;
      return new Response(null, { status: 204 });
    } catch (error) {
      console.error('Account deletion failed:', error instanceof Error ? error.message : 'unknown error');
      return json(502, { error: 'Your account could not be deleted just now. Please try again.' });
    }
  },
};
