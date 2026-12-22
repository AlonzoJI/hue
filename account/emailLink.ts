import { z } from 'zod';

/** Supabase allows one email link per address every 60 seconds. */
export const RESEND_WAIT_SECONDS = 60;

const emailSchema = z.string().trim().pipe(z.email());

export type EmailCheck = { ok: true; email: string } | { ok: false; message: string };

export const checkEmail = (input: string): EmailCheck => {
  if (!input.trim()) return { ok: false, message: 'Enter your email address.' };
  const parsed = emailSchema.safeParse(input);
  return parsed.success
    ? { ok: true, email: parsed.data.toLowerCase() }
    : { ok: false, message: 'That email address looks incomplete. Check it and try again.' };
};

export const waitText = (seconds: number) => (
  seconds <= 1 ? 'You can send another link in a second.' : `You can send another link in ${seconds} seconds.`
);

/** Seconds left before another link can go to the same address, counted on this device. */
export const secondsUntilResend = (sentAt: number | null, now: number) => {
  if (sentAt === null) return 0;
  return Math.max(0, Math.ceil((sentAt + RESEND_WAIT_SECONDS * 1000 - now) / 1000));
};

const authErrorSchema = z.object({
  code: z.string().optional(),
  status: z.number().optional(),
  message: z.string().optional(),
});

/** A plain message for an error from signInWithOtp. */
export const emailLinkErrorText = (error: unknown) => {
  const parsed = authErrorSchema.safeParse(error);
  const { code, status, message = '' } = parsed.success ? parsed.data : {};
  if (code === 'over_email_send_rate_limit') {
    const seconds = Number(message.match(/after (\d+) seconds?/)?.[1]);
    return Number.isFinite(seconds) && seconds > 0 ? waitText(seconds) : 'Too many links were sent just now. Wait a few minutes, then try again.';
  }
  if (code === 'over_request_rate_limit' || status === 429) return 'Too many tries just now. Wait a few minutes, then try again.';
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'That email address looks incomplete. Check it and try again.';
  if (code === 'signup_disabled' || code === 'otp_disabled') return "Email sign-in isn't available right now.";
  if (status === undefined || status === 0) return "Couldn't reach the sign-in service. Check your connection and try again.";
  return "Couldn't send the link. Try again in a moment.";
};
