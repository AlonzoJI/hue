import { BACKGROUND_GAPS, BACKGROUND_ORIGINS, Background, ProficiencyLevel, STAGES, VARIETY_MAX_LENGTH } from '../types.js';

// Shared by the browser and the API, so keep it free of browser-only code at the top level.

export const DEFAULT_STAGE: ProficiencyLevel = 'Understanding';

/** How each stage reads to the person choosing it. */
export const STAGE_DESCRIPTIONS: Record<ProficiencyLevel, string> = {
  Fragments: 'Words and phrases come back, but not whole sentences.',
  Understanding: 'I follow most of it. Answering is the hard part.',
  Rusty: 'I can hold a conversation, but words go missing.',
};

/** Any saved level that is not a current stage, such as the old Beginner, Intermediate or Expert, becomes Understanding. */
export const normalizeStage = (value: unknown): ProficiencyLevel =>
  STAGES.includes(value as ProficiencyLevel) ? value as ProficiencyLevel : DEFAULT_STAGE;

export const DEFAULT_BACKGROUND: Background = { origin: 'home', gap: '5-15', variety: '' };

/** Letters, spaces and light punctuation only, so a variety cannot carry instructions into the AI prompt. */
export const VARIETY_PATTERN = /^[\p{L}\p{M} .,'’()-]*$/u;

export const normalizeVariety = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const variety = value.trim().replace(/\s+/g, ' ');
  return variety.length <= VARIETY_MAX_LENGTH && VARIETY_PATTERN.test(variety) ? variety : '';
};

export const normalizeBackground = (value: unknown): Background => {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof Background, unknown>>;
  return {
    origin: BACKGROUND_ORIGINS.includes(saved.origin as Background['origin'])
      ? saved.origin as Background['origin'] : DEFAULT_BACKGROUND.origin,
    gap: BACKGROUND_GAPS.includes(saved.gap as Background['gap'])
      ? saved.gap as Background['gap'] : DEFAULT_BACKGROUND.gap,
    variety: normalizeVariety(saved.variety),
  };
};

const BACKGROUND_KEY = 'hue-background';
const STAGE_KEY = 'hue-proficiency';

export const loadBackground = (): Background => {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(BACKGROUND_KEY) || 'null');
  } catch {
    // A broken value falls back to the defaults below.
  }
  const background = normalizeBackground(saved);
  localStorage.setItem(BACKGROUND_KEY, JSON.stringify(background));
  return background;
};

export const saveBackground = (background: Background) =>
  localStorage.setItem(BACKGROUND_KEY, JSON.stringify(normalizeBackground(background)));

export const loadStage = (): ProficiencyLevel => {
  const stage = normalizeStage(localStorage.getItem(STAGE_KEY));
  localStorage.setItem(STAGE_KEY, stage);
  return stage;
};

export const saveStage = (stage: ProficiencyLevel) => localStorage.setItem(STAGE_KEY, stage);

/** How each answer reads on the onboarding screen. */
export const ORIGIN_LABELS: Record<Background['origin'], string> = {
  home: 'I grew up with it at home',
  abroad: "I lived where it's spoken",
  school: 'I studied it at school',
  work: 'I used it at work',
  person: 'I spoke it with someone close to me',
};

export const GAP_LABELS: Record<Background['gap'], string> = {
  'under-5': 'Under 5',
  '5-15': '5 to 15',
  'over-15': 'Over 15',
};

const ORIGIN_TEXT: Record<Background['origin'], string> = {
  home: 'grew up speaking it at home',
  abroad: 'picked it up while living abroad',
  school: 'learned it at school',
  work: 'used it at work',
  person: 'spoke it with someone close to them, such as a partner, friend or relative',
};

const GAP_TEXT: Record<Background['gap'], string> = {
  'under-5': 'less than 5 years',
  '5-15': '5 to 15 years',
  'over-15': 'more than 15 years',
};

/** The learner's background as plain sentences for the AI prompts. */
export const describeLearner = (background: Background, stage: ProficiencyLevel, language: string) => {
  const variety = background.variety
    ? ` The variety they know is ${background.variety} ${language}. Treat its words, pronunciation and grammar as correct, not as mistakes.`
    : '';
  return `This person is relearning ${language}, a language they once spoke well and partly lost. They ${ORIGIN_TEXT[background.origin]}, and it has been ${GAP_TEXT[background.gap]} since they used it regularly.${variety} Their stage is "${stage}": ${STAGE_DESCRIPTIONS[stage]}`;
};
