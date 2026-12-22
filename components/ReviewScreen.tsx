import React from 'react';
import { Recording, ScreenAction } from '../types';
import AnswerStrip, { stripLabelFor } from './AnswerStrip';
import { Heading, Pill } from '../ui/parts';
import { languageCode } from '../utils/languageCodes';
import { dayLabel, sessionTitle } from '../utils/sessions';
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

/*
 * Layout. Wide screens: the article on the left and the score on the right, which stays in view.
 * Narrower screens: one column with the score first. Sizes follow Review.dc.html.
 */
const CSS = `
.review { display: grid; grid-template-columns: minmax(0, 1fr); gap: 40px; }
.review-head { display: flex; flex-direction: column; gap: 12px; }
.review-head h1 { max-width: 640px; overflow-wrap: anywhere; }
.review-body { min-width: 0; display: flex; flex-direction: column; gap: 44px; }
.review-section { display: flex; flex-direction: column; gap: 14px; max-width: 640px; }
.review-transcript { font-size: 18px; line-height: 28px; color: var(--muted); white-space: pre-line; overflow-wrap: anywhere; }
.review-lost { color: var(--ink); background: var(--marigold-soft); padding: 2px 4px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.review-gaps { display: flex; flex-direction: column; gap: 36px; }
.review-gap { display: flex; flex-direction: column; gap: 12px; }
.review-example { font-size: 32px; line-height: 40px; font-weight: 500; letter-spacing: -0.03em; overflow-wrap: anywhere; }
.review-back { background: var(--marigold); padding: 2px 9px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.review-list { display: flex; flex-direction: column; gap: 12px; font-size: 18px; line-height: 27px; overflow-wrap: anywhere; }
.review-side { min-width: 0; display: flex; flex-direction: column; gap: 28px; }
.review-score { font-size: 120px; line-height: 104px; font-weight: 500; letter-spacing: -0.065em; }
.review-skills { display: flex; flex-direction: column; gap: 14px; list-style: none; }
.review-skill { display: flex; flex-direction: column; gap: 6px; }
.review-skill-row { display: flex; justify-content: space-between; gap: 12px; }
.review-track { height: 6px; background: var(--track); }
.review-fill { height: 6px; background: var(--ink); }
.review-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
@media (min-width: 1100px) {
  .review {
    grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
    grid-template-areas: "head side" "body side";
    grid-template-rows: auto 1fr;
    gap: 44px 64px;
    align-items: start;
  }
  .review-head { grid-area: head; }
  .review-body { grid-area: body; }
  .review-side { grid-area: side; }
}
/* Only stays in view when the window is tall enough to show all of it, so the buttons stay reachable. */
@media (min-width: 1100px) and (min-height: 720px) {
  .review-side { position: sticky; top: 40px; }
}
@media (max-width: 759px) {
  .review { gap: 32px; }
  .review-body { gap: 36px; }
  .review-side { gap: 22px; }
  .review-score { font-size: 88px; line-height: 80px; }
  .review-example { font-size: 26px; line-height: 34px; letter-spacing: -0.025em; }
}
`;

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
  const transcriptPieces = markPhrases(transcription, gaps.map(gap => gap.said), lang);
  const skillNotes = SKILL_NAMES.filter(([key]) => feedback[key].feedback?.trim());

  return (
    <div className="review fade-in">
      <style>{CSS}</style>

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
          ) : (
            <p className="muted t-large">This session has no transcript.</p>
          )}
        </section>

        {gaps.length > 0 && (
          <section className="review-section" aria-labelledby="review-gaps-title" style={{ gap: 20 }}>
            <h2 id="review-gaps-title" className="t-title">
              {gaps.length === 1 ? 'Your sentence with the word back.' : 'Your sentences with the words back.'}
            </h2>
            <div className="review-gaps">
              {gaps.map((gap, i) => (
                <div key={i} className="review-gap">
                  <p lang={lang} dir="auto" className="review-example">
                    {markPhrases(gap.example, [gap.word], lang).map((piece, j) =>
                      piece.marked ? <span key={j} className="review-back">{piece.text}</span> : piece.text,
                    )}
                  </p>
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
