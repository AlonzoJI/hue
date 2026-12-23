import React from 'react';
import { Recording, ScreenAction } from '../types';
import AnswerStrip, { stripLabelFor } from './AnswerStrip';
import { Heading, Pill } from '../ui/parts';
import { languageCode } from '../utils/languageCodes';
import { dayLabel, sessionTitle } from '../utils/sessions';
import './review/review.css';
import SentencePieces from './review/SentencePieces';
import {
  SKILL_NAMES, headingDetail, languageLine, mainPoint, markPhrases, meaningText, scoreNote,
} from './review/reviewCopy';

export interface ReviewScreenProps {
  recording: Recording;
  /** True right after scoring, false when opened from History or Journey. */
  isNew: boolean;
  primary: ScreenAction;
  secondary?: ScreenAction;
}

/** "Yesterday · Food" or "Dec 18 · Food". The date comes first so a saved question can end in any punctuation. */
const sessionLine = (recording: Recording) => `${dayLabel(recording.id)} · ${sessionTitle(recording)}`;

const ReviewScreen: React.FC<ReviewScreenProps> = ({ recording, primary, secondary }) => {
  const { feedback, transcription } = recording;
  const lang = languageCode(recording.targetLanguage);
  const gaps = feedback.gaps ?? [];
  const kept = feedback.kept ?? [];
  const score = Math.round(feedback.overallScore);
  const language = languageLine(recording);
  const hasTranscript = transcription.trim().length > 0;
  // Sessions from the account arrive without example sentences unless transcripts are synced.
  const hasExamples = gaps.some(gap => gap.example.trim());
  const hasPieces = gaps.some(gap => gap.example.trim() && gap.pieces?.length);
  const transcriptPieces = markPhrases(transcription, gaps.map(gap => gap.said), lang);
  const skillNotes = SKILL_NAMES.filter(([key]) => feedback[key].feedback?.trim());

  return (
    <div className="review fade-in">
      <header className="review-head">
        <p className="muted">{sessionLine(recording)}</p>
        <Heading main={mainPoint(recording)} detail={headingDetail(recording)} />
      </header>

      <aside className="review-side" aria-label="Your score">
        <div>
          <p className="review-score num"><span className="sr-only">Score: </span>{score}</p>
          <p className="muted" style={{ marginTop: 12 }}>{scoreNote(recording)}</p>
        </div>
        <ul className="review-skills" aria-label="Skills, each out of 100">
          {SKILL_NAMES.map(([key, name]) => {
            const value = Math.round(feedback[key].score);
            return (
              <li key={key} className="review-skill">
                <div className="review-skill-row">
                  <span>{name}</span>
                  <span className="muted num">{value}</span>
                </div>
                <div className="review-track" aria-hidden="true">
                  <div className="review-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        {language && <p className="muted">{language}</p>}
        <div className="review-buttons">
          <Pill size="md" onClick={primary.onClick}>{primary.label}</Pill>
          {secondary && <Pill size="md" variant="quiet" onClick={secondary.onClick}>{secondary.label}</Pill>}
        </div>
      </aside>

      <article className="review-body">
        <section className="review-section" aria-label="Your answer">
          {hasTranscript ? (
            <>
              <AnswerStrip
                transcript={transcription}
                gaps={gaps}
                lang={lang}
                size="large"
                label={stripLabelFor(transcription, gaps, lang)}
              />
              <p lang={lang} dir="auto" className="review-transcript">
                {transcriptPieces.map((piece, i) =>
                  piece.marked ? <span key={i} className="review-lost">{piece.text}</span> : piece.text,
                )}
              </p>
            </>
          ) : recording.stripShape ? (
            <>
              {recording.stripShape.lengths.length > 0 && (
                <AnswerStrip
                  transcript=""
                  shape={recording.stripShape}
                  lang={lang}
                  size="large"
                  label={stripLabelFor('', undefined, lang, recording.stripShape)}
                />
              )}
              <p className="muted t-large">The transcript is only on the device where you recorded this.</p>
            </>
          ) : (
            <p className="muted t-large">This session has no transcript.</p>
          )}
        </section>

        {gaps.length > 0 && (
          <section className="review-section" aria-labelledby="review-gaps-title" style={{ gap: 20 }}>
            <h2 id="review-gaps-title" className="t-title">
              {hasExamples
                ? (gaps.length === 1 ? 'Your sentence with the word back.' : 'Your sentences with the words back.')
                : (gaps.length === 1 ? 'The word that got away.' : 'The words that got away.')}
              {hasPieces && <span className="muted"> Tap any word to see what it does.</span>}
            </h2>
            <div className="review-gaps">
              {gaps.map((gap, i) => (
                <div key={i} className="review-gap">
                  {gap.example.trim() && gap.pieces?.length ? (
                    <SentencePieces pieces={gap.pieces} word={gap.word} lang={lang} />
                  ) : gap.example.trim() && (
                    <p lang={lang} dir="auto" className="review-example">
                      {markPhrases(gap.example, [gap.word], lang).map((piece, j) =>
                        piece.marked ? <span key={j} className="review-back">{piece.text}</span> : piece.text,
                      )}
                    </p>
                  )}
                  <p className="t-large">
                    <span lang={lang} dir="auto" style={{ fontWeight: 500 }}>{gap.word}</span>
                    {gap.meaning.trim() && <span className="muted"> {meaningText(gap.meaning)}</span>}
                    {gap.said.trim() && (
                      <span className="muted"> You said “<span dir="auto">{gap.said.trim()}</span>” instead.</span>
                    )}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {kept.length > 0 && (
          <section className="review-section" aria-labelledby="review-kept-title">
            <h2 id="review-kept-title" className="t-title">Still there</h2>
            <div className="review-list">
              {kept.map((item, i) => (
                <p key={i}>
                  <span lang={lang} dir="auto">{item.quote}</span>
                  {item.note && <span className="muted"> {item.note}</span>}
                </p>
              ))}
            </div>
          </section>
        )}

        {skillNotes.length > 0 && (
          <section className="review-section" aria-labelledby="review-skills-title">
            <h2 id="review-skills-title" className="t-title">How each skill went</h2>
            <div className="review-list">
              {skillNotes.map(([key, name]) => (
                <p key={key}>
                  <span style={{ fontWeight: 500 }}>{name}</span>{' '}
                  <span className="muted">{feedback[key].feedback}</span>
                </p>
              ))}
            </div>
          </section>
        )}
      </article>
    </div>
  );
};

export default ReviewScreen;
