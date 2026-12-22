import { createHmac, randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { DAILY_RECORDING_LIMIT, utcDay } from '../utils/dailyLimit.js';
import { limitKey } from './limitKey.js';

// Daily limits per visitor, counted per UTC day. The count lives in the database, keyed by a
// salted hash of the IP, so it survives restarts and is shared by every server instance.
// The IP itself is never stored or logged. When the database can't be used, each server
// instance counts in memory instead, the way it did before.

export const WORDS_DAILY_LIMIT = 40;
export const SPEAK_DAILY_LIMIT = 60;

export type UsageBucket = 'score' | 'words' | 'speak';

export const DAILY_LIMITS: Record<UsageBucket, number> = {
  score: DAILY_RECORDING_LIMIT,
  words: WORDS_DAILY_LIMIT,
  speak: SPEAK_DAILY_LIMIT,
};

const HEX_SALT = /^[0-9a-f]{64}$/i;
const BASE64_SALT = /^[A-Za-z0-9+/]{43}=$/;
const DATABASE_TIMEOUT_MS = 2000;

/**
 * The 32 secret bytes in IP_HASH_SALT, or null when it is missing or the wrong shape.
 * Takes 64 hex characters, and also the 44-character base64 that scripts/local-env.mjs writes.
 */
export const readSalt = (salt: string | undefined): Buffer | null => {
  if (!salt) return null;
  if (HEX_SALT.test(salt)) return Buffer.from(salt, 'hex');
  if (BASE64_SALT.test(salt)) return Buffer.from(salt, 'base64');
  return null;
};

/** HMAC-SHA256 of the IP with the salt, as 64 lowercase hex characters. */
export const hashIp = (ip: string, salt: string | Buffer) =>
  createHmac('sha256', typeof salt === 'string' ? Buffer.from(salt, 'hex') : salt).update(ip).digest('hex');

/** Counts per key per UTC day in this process's memory. Resets on a restart; each instance keeps its own. */
export class DailyCounter {
  private byKey = new Map<string, { day: string; count: number }>();
  constructor(readonly limit: number) {}

  /** Uses one of today's requests for this key, or returns null when none are left. */
  reserve(key: string) {
    const today = utcDay();
    if (this.byKey.size > 10_000) {
      for (const [savedKey, entry] of this.byKey) if (entry.day !== today) this.byKey.delete(savedKey);
    }
    const entry = this.byKey.get(key);
    const used = entry?.day === today ? entry.count : 0;
    if (used >= this.limit) return null;
    this.byKey.set(key, { day: today, count: used + 1 });
    return this.limit - (used + 1);
  }

  /** Gives one back, for requests that should not count. */
  release(key: string) {
    const entry = this.byKey.get(key);
    if (entry?.day === utcDay() && entry.count > 0) entry.count -= 1;
  }
}

export interface UsageSettings {
  supabaseUrl?: string;
  secretKey?: string;
  /** IP_HASH_SALT: 64 hex characters (or 32 bytes in base64). */
  salt?: string;
  timeoutMs?: number;
  /** Only for tests. */
  limits?: Partial<Record<UsageBucket, number>>;
}

export const usageSettingsFromEnv = (): UsageSettings => ({
  supabaseUrl: process.env.SUPABASE_URL,
  secretKey: process.env.SUPABASE_SECRET_KEY,
  salt: process.env.IP_HASH_SALT,
});

/** One request taken from today's allowance. */
export interface UsageTicket {
  /** How many are left today after this one. */
  remaining: number;
  /** Where the count was kept. A give-back always goes to the same place. */
  store: 'database' | 'memory';
  /** Gives this request back, for requests that should not count. Never throws. */
  giveBack: () => Promise<void>;
}

const takeResultSchema = z.number().int().min(0).nullable();

const describeError = (error: unknown) => {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return String(error);
};

export class UsageLimiter {
  private readonly database: SupabaseClient | null;
  private readonly salt: Buffer;
  private readonly timeoutMs: number;
  private readonly limits: Record<UsageBucket, number>;
  private readonly memory: Record<UsageBucket, DailyCounter>;

  constructor(settings: UsageSettings) {
    const salt = readSalt(settings.salt);
    // Without a configured salt, memory counts still key on a hash, with a salt that lives only in this process.
    this.salt = salt ?? randomBytes(32);
    this.database = salt && settings.supabaseUrl && settings.secretKey
      ? createClient(settings.supabaseUrl, settings.secretKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        db: { retry: false },
      })
      : null;
    this.timeoutMs = settings.timeoutMs ?? DATABASE_TIMEOUT_MS;
    this.limits = { ...DAILY_LIMITS, ...settings.limits };
    this.memory = {
      score: new DailyCounter(this.limits.score),
      words: new DailyCounter(this.limits.words),
      speak: new DailyCounter(this.limits.speak),
    };
  }

  /** Whether counts go to the database first. False means memory only. */
  get usesDatabase() {
    return this.database !== null;
  }

  limitFor(bucket: UsageBucket) {
    return this.limits[bucket];
  }

  /** Takes one of today's requests for this IP, or returns null when none are left. */
  async take(ip: string, bucket: UsageBucket): Promise<UsageTicket | null> {
    // Counted per IPv4 address or IPv6 /64 block, so one person can't use many addresses.
    const keyHash = hashIp(limitKey(ip), this.salt);
    if (this.database) {
      try {
        const remaining = await this.takeFromDatabase(this.database, keyHash, bucket);
        if (remaining === null) return null;
        return { remaining, store: 'database', giveBack: () => this.giveBackToDatabase(keyHash, bucket) };
      } catch (error) {
        console.warn(`Daily limits are counting in memory; the database could not be used: ${describeError(error)}`);
      }
    }
    return this.takeFromMemory(keyHash, bucket);
  }

  private async takeFromDatabase(database: SupabaseClient, keyHash: string, bucket: UsageBucket) {
    const { data, error } = await database
      .rpc('take_usage', { p_key_hash: keyHash, p_bucket: bucket, p_limit: this.limits[bucket] })
      .abortSignal(AbortSignal.timeout(this.timeoutMs));
    if (error) throw error;
    return takeResultSchema.parse(data);
  }

  private takeFromMemory(keyHash: string, bucket: UsageBucket): UsageTicket | null {
    const counter = this.memory[bucket];
    const remaining = counter.reserve(keyHash);
    if (remaining === null) return null;
    return {
      remaining,
      store: 'memory',
      giveBack: async () => counter.release(keyHash),
    };
  }

  private async giveBackToDatabase(keyHash: string, bucket: UsageBucket) {
    if (!this.database) return;
    try {
      const { error } = await this.database
        .rpc('give_back_usage', { p_key_hash: keyHash, p_bucket: bucket })
        .abortSignal(AbortSignal.timeout(this.timeoutMs));
      if (error) throw error;
    } catch (error) {
      console.warn(`A daily limit could not be given back: ${describeError(error)}`);
    }
  }
}
