import type { Recording, WordGap } from '../types';
import { sampleRecording } from '../sync/sampleRecording';

// Sessions for progress tests, built from the measures that matter. Not used by the app.

export interface SessionSpec {
  /** Day of December 2026, recorded at 18:00 UTC. */
  day: number;
  language?: string;
  /** Words in the language. */
  target?: number;
  /** Words in other languages. */
  other?: number;
  /** Words in the language a minute. Null when the recording was too short. */
  pace?: number | null;
  onTopic?: boolean;
  /** Leave the metrics out, like a session from before measuring began. */
  noMetrics?: boolean;
  /** Words that got away. */
  lost?: string[];
  /** Practice words used. */
  used?: string[];
  /** The skill scores, which must never move the speaking level. */
  overall?: number;
}

export const dayId = (day: number) => new Date(Date.UTC(2026, 11, day, 18)).toISOString();

export const session = (spec: SessionSpec): Recording => {
  const base = sampleRecording(dayId(spec.day));
  const gaps: WordGap[] = (spec.lost ?? []).map(word => ({ said: 'the thing', word, meaning: 'a thing', example: `Una frase con ${word}.` }));
  const target = spec.target ?? 40;
  return {
    ...base,
    targetLanguage: spec.language ?? 'Spanish',
    feedback: {
      ...base.feedback,
      overallScore: spec.overall ?? base.feedback.overallScore,
      gaps,
      challengeWordsUsed: (spec.used ?? []).map(word => ({ word, used: true, feedback: '' })),
    },
    challengeWords: spec.used ?? [],
    metrics: spec.noMetrics ? undefined : {
      durationSeconds: 60,
      targetWords: target,
      otherWords: spec.other ?? 0,
      targetWordsPerMinute: spec.pace === undefined ? target : spec.pace,
      onTopic: spec.onTopic ?? true,
      topicId: 'food',
      scoringVersion: 2,
    },
  };
};
