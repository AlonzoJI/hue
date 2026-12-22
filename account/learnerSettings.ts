import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { BACKGROUND_GAPS, BACKGROUND_ORIGINS, STAGES, type Background, type ProficiencyLevel } from '../types';
import { normalizeBackground, normalizeStage } from '../utils/learner';

// Learner settings: the language, the stage, and how the person learned the language. They live
// in this browser and, for a signed-in person, in profiles too, so a new device can skip the
// welcome questions. The first name stays in the browser. Each copy carries the time it last
// changed, and the newer copy wins. Takes the client as an argument so it runs in tests too.

export interface LearnerSettings {
  language: string;
  stage: ProficiencyLevel;
  background: Background;
  /** ISO time the settings last changed, or null for settings saved before they had one. */
  updatedAt: string | null;
}

const LANGUAGE_KEY = 'hue-language';
const STAGE_KEY = 'hue-proficiency';
const BACKGROUND_KEY = 'hue-background';
export const SETTINGS_AT_KEY = 'hue-settings-at';

/** This browser's settings, or null before the welcome steps have set a language. */
export const readLocalSettings = (storage: Pick<Storage, 'getItem'> = localStorage): LearnerSettings | null => {
  const language = storage.getItem(LANGUAGE_KEY);
  if (!language) return null;
  let background: unknown = null;
  try {
    background = JSON.parse(storage.getItem(BACKGROUND_KEY) || 'null');
  } catch {
    // A broken value falls back to the defaults.
  }
  return {
    language,
    stage: normalizeStage(storage.getItem(STAGE_KEY)),
    background: normalizeBackground(background),
    updatedAt: storage.getItem(SETTINGS_AT_KEY),
  };
};

export const writeLocalSettings = (settings: LearnerSettings, storage: Pick<Storage, 'setItem'> = localStorage) => {
  storage.setItem(LANGUAGE_KEY, settings.language);
  storage.setItem(STAGE_KEY, settings.stage);
  storage.setItem(BACKGROUND_KEY, JSON.stringify(normalizeBackground(settings.background)));
  if (settings.updatedAt) storage.setItem(SETTINGS_AT_KEY, settings.updatedAt);
};

/** Marks this browser's settings as just changed, so they replace the account's copy. */
export const touchLocalSettings = (now = new Date(), storage: Pick<Storage, 'setItem'> = localStorage) =>
  storage.setItem(SETTINGS_AT_KEY, now.toISOString());

const cloudSchema = z.object({
  language: z.string().min(1).max(40).nullable(),
  stage: z.enum(STAGES).nullable(),
  origin: z.enum(BACKGROUND_ORIGINS).nullable(),
  gap: z.enum(BACKGROUND_GAPS).nullable(),
  variety: z.string().nullable(),
  settings_updated_at: z.string().nullable(),
}).nullable();

/** The account's settings, or null when it has none yet. Throws when the account can't be reached. */
export const readCloudSettings = async (client: SupabaseClient, userId: string): Promise<LearnerSettings | null> => {
  const { data, error } = await client
    .from('profiles')
    .select('language, stage, origin, gap, variety, settings_updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  const row = cloudSchema.parse(data);
  if (!row?.language || !row.stage || !row.origin || !row.gap) return null;
  return {
    language: row.language,
    stage: row.stage,
    background: normalizeBackground({ origin: row.origin, gap: row.gap, variety: row.variety ?? '' }),
    // Postgres writes +00:00 where the browser writes Z. Keep one form.
    updatedAt: row.settings_updated_at ? new Date(row.settings_updated_at).toISOString() : null,
  };
};

export const writeCloudSettings = async (client: SupabaseClient, userId: string, settings: LearnerSettings) => {
  const background = normalizeBackground(settings.background);
  const { error } = await client.from('profiles').upsert({
    user_id: userId,
    language: settings.language,
    stage: settings.stage,
    origin: background.origin,
    gap: background.gap,
    variety: background.variety,
    settings_updated_at: settings.updatedAt ?? new Date(0).toISOString(),
  }, { onConflict: 'user_id' });
  if (error) throw error;
};

const time = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0);

const same = (a: LearnerSettings, b: LearnerSettings) =>
  a.language === b.language && a.stage === b.stage
  && JSON.stringify(normalizeBackground(a.background)) === JSON.stringify(normalizeBackground(b.background));

export type SettingsPlan =
  | { kind: 'nothing' }
  | { kind: 'use-account'; settings: LearnerSettings }
  | { kind: 'send-local'; settings: LearnerSettings };

/**
 * Which copy wins. A copy that is missing loses. Otherwise the newer one wins, and the account's
 * copy wins a tie, so a browser with old undated settings takes what the account has.
 */
export const planSettings = (local: LearnerSettings | null, cloud: LearnerSettings | null): SettingsPlan => {
  if (!local && !cloud) return { kind: 'nothing' };
  if (!cloud) return { kind: 'send-local', settings: local! };
  if (!local) return { kind: 'use-account', settings: cloud };
  if (same(local, cloud)) return { kind: 'nothing' };
  return time(local.updatedAt) > time(cloud.updatedAt)
    ? { kind: 'send-local', settings: local }
    : { kind: 'use-account', settings: cloud };
};

/**
 * Brings this browser and the account into line and returns the settings to show, or null when
 * the browser has none yet and neither does the account. Keeps the browser's copy when the
 * account can't be reached.
 */
export const syncLearnerSettings = async (
  client: SupabaseClient, userId: string, storage: Storage = localStorage,
): Promise<LearnerSettings | null> => {
  const local = readLocalSettings(storage);
  let cloud: LearnerSettings | null;
  try {
    cloud = await readCloudSettings(client, userId);
  } catch {
    return local;
  }
  const plan = planSettings(local, cloud);
  if (plan.kind === 'use-account') {
    writeLocalSettings(plan.settings, storage);
    return plan.settings;
  }
  if (plan.kind === 'send-local') {
    // A failed send is tried again the next time Hue opens, because this copy stays newer.
    await writeCloudSettings(client, userId, plan.settings).catch(() => undefined);
  }
  return local;
};
