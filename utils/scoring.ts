/**
 * Bump this whenever the scoring rules change, so saved scores can be told apart.
 * 1: five skills from Gemini, adjusted for the language mix and the topic, overall is their average.
 */
export const SCORING_VERSION = 1;

/** Up to 30% of an answer can be in another language before any score is reduced. */
export const FULL_CREDIT_SHARE = 0.7;
/** An answer that is off the topic never reaches this overall score. */
export const OFF_TOPIC_CEILING = 50;

export const SKILLS = ['grammar', 'pronunciation', 'fluency', 'vocabulary', 'clarity'] as const;
export type Skill = typeof SKILLS[number];

const clamp = (score: number) => Math.max(1, Math.min(100, Math.round(score)));

/**
 * Applies the language-mix and topic rules to the five skill scores Gemini gave.
 * - share = target-language words / all words.
 * - At a share of 70% or more nothing changes. Below it, each skill is multiplied by share / 70%.
 * - No target-language words at all: every skill scores 1.
 * - Off topic: each skill is capped at 49, so the average stays below 50.
 * The overall score is the average of the five skills.
 */
export const scoreAnswer = (
  scores: Record<Skill, number>,
  targetWords: number,
  otherWords: number,
  onTopic: boolean,
) => {
  const target = Math.max(0, Math.round(targetWords));
  const other = Math.max(0, Math.round(otherWords));
  const share = target + other === 0 ? 0 : target / (target + other);
  const factor = target === 0 ? 0 : Math.min(1, share / FULL_CREDIT_SHARE);

  const skills = Object.fromEntries(SKILLS.map(skill => {
    let score = target === 0 ? 1 : clamp(scores[skill] * factor);
    if (!onTopic) score = Math.min(score, OFF_TOPIC_CEILING - 1);
    return [skill, score];
  })) as Record<Skill, number>;

  const overall = Math.round(SKILLS.reduce((sum, skill) => sum + skills[skill], 0) / SKILLS.length);
  return { skills, overall, targetShare: Math.round(share * 100) };
};

/** Target-language words per minute, or null when the recording is too short for the number to mean much. */
export const wordsPerMinute = (targetWords: number, durationSeconds: number) =>
  durationSeconds >= 5 ? Math.round((targetWords / durationSeconds) * 60 * 10) / 10 : null;
