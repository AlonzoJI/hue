
/** Relearner stages, from least to most recovered. */
export const STAGES = ['Fragments', 'Understanding', 'Rusty'] as const;
export type ProficiencyLevel = typeof STAGES[number];

export const BACKGROUND_ORIGINS = ['home', 'abroad', 'school', 'work', 'person'] as const;
export const BACKGROUND_GAPS = ['under-5', '5-15', 'over-15'] as const;
export const VARIETY_MAX_LENGTH = 40;

/** Where the person learned the language, how long since they used it, and which regional variety. */
export interface Background {
  origin: typeof BACKGROUND_ORIGINS[number];
  gap: typeof BACKGROUND_GAPS[number];
  variety: string; // Optional, up to 40 characters, such as "Guatemalan". Empty when not given.
}

/** A practice word in the target language with a short English meaning. */
export interface ChallengeWord {
  word: string;
  meaning: string;
}

/** Today's question and follow-ups written in the target language, with practice words. */
export interface LocalizedTopic {
  prompt: string;
  followUps: string[];
  words: ChallengeWord[];
}

export interface FeedbackItem {
  score: number; // 1-100
  feedback: string;
}

export interface ChallengeWordFeedback {
  word: string;
  used: boolean;
  feedback: string;
}

export interface AIFeedback {
  grammar: FeedbackItem;
  pronunciation: FeedbackItem;
  fluency: FeedbackItem;
  vocabulary: FeedbackItem;
  clarity: FeedbackItem;
  overallScore: number; // 1-100
  challengeWordsUsed: ChallengeWordFeedback[];
  targetShare?: number; // Percent of words in the target language. Missing on older recordings.
}

export interface Recording {
  id: string;
  prompt: string;
  transcription: string;
  feedback: AIFeedback;
  date: string;
  targetLanguage: string;
  challengeWords: string[];
  proficiencyLevel: ProficiencyLevel;
  background?: Background; // Missing on recordings saved before backgrounds existed.
}

export enum Screen {
  Onboarding,
  Prompt,
  Recording,
  Loading,
  Feedback,
  Complete,
  Dashboard,
  Profile,
}
