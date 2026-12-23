import type { AIFeedback, FeedbackItem, Recording, RecordingMetrics, WordGap } from '../types';
import { STAGES } from '../types';
import { findTopic } from '../prompts';
import { buildStrip } from '../utils/strip';
import { languageCode } from '../utils/languageCodes';
import { normalizeStage } from '../utils/learner';
import { checkPieces } from '../utils/sentencePieces';
import type {
  LocalRecall, LocalWord, RecallKind, RecallRow, SessionRow, TextDetails, TextRow, WordRow,
} from './types';

/**
 * The first `max` characters, counted the way the database counts them (code points), so a cut never
 * splits an emoji or other character in two and makes a row the database refuses.
 */
export const clip = (text: string, max: number) => {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('');
};

// Turns Recordings into cloud rows and back. Only sessions_texts rows may carry what the person
// said or the written feedback; everything else is numbers, dates, Hue's own words and meanings.

const SKILLS = ['grammar', 'pronunciation', 'fluency', 'vocabulary', 'clarity'] as const;
const MAX_STRIP_WORDS = 2000;
const MAX_WORD = 60;
const MAX_MEANING = 80;

/** The merge key for a word across devices: NFC, lowercased, trimmed. */
export const wordKeyOf = (word: string) => word.normalize('NFC').toLowerCase().trim();

export const wordId = (language: string, wordKey: string) => `${language}|${wordKey}`;

export const recallId = (language: string, wordKey: string, sessionId: string, kind: RecallKind) =>
  `${language}|${wordKey}|${sessionId}|${kind}`;

const score = (value: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)));
const tenth = (value: number) => Math.max(0, Math.round(value * 10) / 10);
const count = (value: number) => Math.max(0, Math.round(value));

/** The strip of an answer as shapes only. Sessions from the cloud already carry theirs. */
export const stripShapeOf = (rec: Recording) => {
  if (!rec.transcription.trim() && rec.stripShape) return rec.stripShape;
  const words = buildStrip(rec.transcription, rec.feedback.gaps, languageCode(rec.targetLanguage)).slice(0, MAX_STRIP_WORDS);
  return { lengths: words.map(word => word.units), lost: words.map(word => word.lost) };
};

/** Sessions the cloud can hold: an id that is a time, and a language name it accepts. Others stay on the device. */
export const canSync = (rec: Recording) =>
  rec.id.length > 0 && rec.id.length <= 64 && !Number.isNaN(Date.parse(rec.id))
  && rec.targetLanguage.length > 0 && rec.targetLanguage.length <= 40;

/** The sessions row: scores, measurements, practice words and the strip shape. No text the person said. */
export const sessionRow = (rec: Recording, userId: string): SessionRow => {
  const { feedback, metrics } = rec;
  const strip = stripShapeOf(rec);
  const topicId = metrics?.topicId && metrics.topicId.length <= 64 ? metrics.topicId : null;
  return {
    user_id: userId,
    client_id: rec.id,
    recorded_at: new Date(rec.id).toISOString(),
    language: rec.targetLanguage,
    stage: normalizeStage(rec.proficiencyLevel),
    topic_id: topicId,
    prompt_en: rec.prompt ? clip(rec.prompt, 400) : null,
    overall_score: score(feedback.overallScore),
    grammar_score: score(feedback.grammar.score),
    pronunciation_score: score(feedback.pronunciation.score),
    fluency_score: score(feedback.fluency.score),
    vocabulary_score: score(feedback.vocabulary.score),
    clarity_score: score(feedback.clarity.score),
    target_share: feedback.targetShare === undefined ? null : score(feedback.targetShare),
    duration_seconds: metrics ? Math.min(99999.9, tenth(metrics.durationSeconds)) : null,
    target_words: metrics ? count(metrics.targetWords) : null,
    other_words: metrics ? count(metrics.otherWords) : null,
    target_wpm: metrics?.targetWordsPerMinute == null ? null : Math.min(99999.9, tenth(metrics.targetWordsPerMinute)),
    on_topic: metrics ? metrics.onTopic : null,
    scoring_version: metrics ? count(metrics.scoringVersion) : null,
    // The database allows at most 20 practice words per session.
    challenge_words: (feedback.challengeWordsUsed ?? []).slice(0, 20).map(item => ({ word: clip(item.word, 60), used: !!item.used })),
    strip_lengths: strip.lengths,
    strip_lost: strip.lost,
  };
};

/** Gaps whose word and meaning fit the cloud's limits. Others stay on the device only. */
const syncableGaps = (rec: Recording) =>
  (rec.feedback.gaps ?? []).filter(gap => {
    const key = wordKeyOf(gap.word);
    return key.length > 0 && key.length <= MAX_WORD && gap.word.trim().length <= MAX_WORD && gap.meaning.trim().length > 0;
  });

/** One word per gap in this session. */
export const wordsFromRecording = (rec: Recording, now: string): LocalWord[] =>
  syncableGaps(rec).map(gap => {
    const wordKey = wordKeyOf(gap.word);
    return {
      key: wordId(rec.targetLanguage, wordKey),
      language: rec.targetLanguage,
      wordKey,
      word: gap.word.trim(),
      meaning: clip(gap.meaning.trim(), MAX_MEANING),
      firstLostAt: new Date(rec.id).toISOString(),
      updatedAt: now,
      sent: false,
    };
  });

/**
 * Recall events from a session: "lost" for each gap, and "used" for each practice word marked used
 * that matches a word the person already has.
 */
export const recallsFromRecording = (rec: Recording, knownWordKeys: ReadonlySet<string>): LocalRecall[] => {
  const at = new Date(rec.id).toISOString();
  const language = rec.targetLanguage;
  const make = (wordKey: string, kind: RecallKind): LocalRecall => ({
    key: recallId(language, wordKey, rec.id, kind), language, wordKey, sessionId: rec.id, kind, at, sent: false,
  });
  const lost = syncableGaps(rec).map(gap => make(wordKeyOf(gap.word), 'lost'));
  const used = (rec.feedback.challengeWordsUsed ?? [])
    .filter(item => item.used && knownWordKeys.has(wordId(language, wordKeyOf(item.word))))
    .map(item => make(wordKeyOf(item.word), 'used'));
  const unique = new Map([...lost, ...used].map(recall => [recall.key, recall]));
  return [...unique.values()];
};

/** Merges new words into the ones already known. A new meaning counts as a change; the same one does not. */
export const mergeNewWords = (known: ReadonlyMap<string, LocalWord>, incoming: LocalWord[]): LocalWord[] => {
  const changed = new Map<string, LocalWord>();
  for (const word of incoming) {
    const current = changed.get(word.key) ?? known.get(word.key);
    if (!current) { changed.set(word.key, word); continue; }
    const firstLostAt = word.firstLostAt < current.firstLostAt ? word.firstLostAt : current.firstLostAt;
    const sameText = current.word === word.word && current.meaning === word.meaning;
    if (sameText && firstLostAt === current.firstLostAt) continue;
    changed.set(word.key, sameText
      ? { ...current, firstLostAt, sent: false }
      : { ...current, word: word.word, meaning: word.meaning, firstLostAt, updatedAt: word.updatedAt, sent: false });
  }
  return [...changed.values()];
};

export const wordRow = (word: LocalWord, userId: string): WordRow => ({
  user_id: userId,
  language: word.language,
  word_key: word.wordKey,
  word: word.word,
  meaning: word.meaning,
  first_lost_at: word.firstLostAt,
  updated_at: word.updatedAt,
});

export const recallRow = (recall: LocalRecall, userId: string): RecallRow => ({
  user_id: userId,
  language: recall.language,
  word_key: recall.wordKey,
  session_client_id: recall.sessionId,
  kind: recall.kind,
  at: recall.at,
});

/** The texts row. Only sent while the person has turned transcript sync on. */
export const textRow = (rec: Recording, userId: string): TextRow => {
  const { feedback } = rec;
  const details: TextDetails = {
    skills: Object.fromEntries(SKILLS.map(skill => [skill, feedback[skill].feedback ?? ''])) as TextDetails['skills'],
    kept: (feedback.kept ?? []).map(item => ({ quote: item.quote, note: item.note })),
    gaps: (feedback.gaps ?? []).map(gap => ({
      word: gap.word,
      said: gap.said,
      example: gap.example,
      ...(gap.pieces?.length && { pieces: gap.pieces.map(piece => ({ text: piece.text, meaning: piece.meaning, note: piece.note })) }),
    })),
    practice: (feedback.challengeWordsUsed ?? []).map(item => ({ word: item.word, feedback: item.feedback ?? '' })),
  };
  return { user_id: userId, client_id: rec.id, transcription: clip(rec.transcription, 20000), details };
};

/** The English question for a session from the cloud: from its topic, else the saved English text. */
const promptFor = (row: SessionRow, stage: Recording['proficiencyLevel']) => {
  const topic = row.topic_id ? findTopic(row.topic_id) : undefined;
  return topic?.stages[stage].prompt ?? row.prompt_en ?? '';
};

const metricsFor = (row: SessionRow): RecordingMetrics | undefined => {
  if (row.duration_seconds === null || row.target_words === null || row.other_words === null
    || row.on_topic === null || row.scoring_version === null) return undefined;
  return {
    durationSeconds: Number(row.duration_seconds),
    targetWords: row.target_words,
    otherWords: row.other_words,
    targetWordsPerMinute: row.target_wpm === null ? null : Number(row.target_wpm),
    onTopic: row.on_topic,
    topicId: row.topic_id ?? '',
    scoringVersion: row.scoring_version,
  };
};

/**
 * A session from the cloud as a Recording. Gaps come from its "lost" recalls and the person's words.
 * What they said and the written feedback are only there when texts were synced.
 */
export const recordingFromCloud = (
  row: SessionRow,
  words: ReadonlyMap<string, { word: string; meaning: string }>,
  recalls: readonly RecallRow[],
  text: TextRow | undefined,
): Recording => {
  const stage = STAGES.includes(row.stage as Recording['proficiencyLevel']) ? row.stage as Recording['proficiencyLevel'] : 'Understanding';
  const details = text?.details;
  const gaps: WordGap[] = recalls
    .filter(recall => recall.session_client_id === row.client_id && recall.kind === 'lost' && recall.language === row.language)
    .map(recall => {
      const word = words.get(wordId(recall.language, recall.word_key));
      const said = details?.gaps.find(gap => wordKeyOf(gap.word) === recall.word_key);
      const rebuilt: WordGap = {
        word: word?.word ?? recall.word_key,
        meaning: word?.meaning ?? '',
        said: said?.said ?? '',
        example: said?.example ?? '',
      };
      // Pieces come back only with the synced texts, and only if they still join into the example.
      const pieces = said?.pieces && checkPieces(said.pieces, rebuilt.example, rebuilt.word, languageCode(row.language));
      return pieces ? { ...rebuilt, pieces } : rebuilt;
    });
  const item = (skill: typeof SKILLS[number], value: number): FeedbackItem => ({ score: value, feedback: details?.skills[skill] ?? '' });
  const feedback: AIFeedback = {
    grammar: item('grammar', row.grammar_score),
    pronunciation: item('pronunciation', row.pronunciation_score),
    fluency: item('fluency', row.fluency_score),
    vocabulary: item('vocabulary', row.vocabulary_score),
    clarity: item('clarity', row.clarity_score),
    overallScore: row.overall_score,
    challengeWordsUsed: row.challenge_words.map(cw => ({
      word: cw.word,
      used: cw.used,
      feedback: details?.practice.find(p => p.word === cw.word)?.feedback ?? '',
    })),
    ...(row.target_share !== null && { targetShare: row.target_share }),
    kept: details?.kept ?? [],
    gaps,
  };
  const metrics = metricsFor(row);
  return {
    id: row.client_id,
    prompt: promptFor(row, stage),
    transcription: text?.transcription ?? '',
    feedback,
    date: new Date(row.recorded_at).toLocaleString(),
    targetLanguage: row.language,
    challengeWords: row.challenge_words.map(cw => cw.word),
    proficiencyLevel: stage,
    ...(metrics && { metrics }),
    stripShape: { lengths: row.strip_lengths, lost: row.strip_lost },
  };
};
