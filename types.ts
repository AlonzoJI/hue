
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

/** Something they still have, quoted from their own answer. */
export interface KeptItem {
  quote: string;
  note: string;
}

/** One tappable piece of a corrected sentence. The pieces' text joins back into the exact sentence. */
export interface SentencePiece {
  text: string; // Exactly as it appears in the sentence, spaces and punctuation included.
  meaning: string; // Short English meaning.
  note: string; // What it does in the sentence, in plain words.
}

/** A word they reached for and couldn't find. */
export interface WordGap {
  said: string; // What they said instead, from the transcription.
  word: string; // The word in the target language.
  meaning: string; // Short English meaning.
  example: string; // Their own sentence with the word in place.
  pieces?: SentencePiece[]; // Missing on older sessions, or when the pieces did not join back into `example`.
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
  kept?: KeptItem[]; // Missing on older recordings.
  gaps?: WordGap[]; // Missing on older recordings.
}

/** What was measured for one session. Saved only on sessions recorded after measuring began. */
export interface RecordingMetrics {
  durationSeconds: number; // Measured by the recorder, to a tenth of a second.
  targetWords: number; // Words in the target language, counted by Gemini.
  otherWords: number; // Words in any other language, counted by Gemini.
  targetWordsPerMinute: number | null; // Null when the recording was too short to say.
  onTopic: boolean;
  topicId: string;
  scoringVersion: number; // Which scoring rules produced the scores. See utils/scoring.ts.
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
  metrics?: RecordingMetrics; // Missing on recordings saved before measuring began. Never filled in afterwards.
  /**
   * The answer strip as shapes only. Set on sessions that came from the cloud, which arrive without
   * their transcript, so the strip can still be drawn. Missing on sessions recorded on this device.
   */
  stripShape?: StripShape;
}

/** Each word's length in character widths and whether it got away. No letters. */
export interface StripShape {
  lengths: number[];
  lost: boolean[];
}

/** The question as it is shown right now: in the target language, or in English. */
export interface ShownTopic {
  prompt: string;
  followUps: readonly string[];
  lang: string; // BCP 47 code for the text, such as "es" or "en".
}

/** Switches the question between the target language and English. Missing when there is nothing to switch to. */
export interface TopicToggle {
  label: string;
  onClick: () => void;
}

/** A button the app hands to a screen, such as "Try again". */
export interface ScreenAction {
  label: string;
  onClick: () => void;
}
