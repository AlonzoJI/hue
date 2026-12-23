import React, { useId, useMemo, useState } from 'react';
import { Recording } from '../../types';
import { Heading, Note } from '../../ui/parts';
import AnswerStrip from '../AnswerStrip';
import { lostText, openOnPlainClick } from '../history/sessionLink';
import { dayLabel, sessionTitle } from '../../utils/sessions';
import { languageCode } from '../../utils/languageCodes';
import { routeHref } from '../../utils/route';
import { hasMetrics, progressPoints, valueOf, withinRange, type Measure, type ProgressPoint, type RecallEvent } from '../../progress/progress';
import { RANGES, headlineFor, measureName, noPaceText, rangeStart, scaleMax, scaleText, shortValue, skippedText, valueSentence, type RangeKey } from './chartCopy';
import ChartBars from './ChartBars';
import '../history/history.css';
import './chart.css';

export interface JourneyChartProps {
  /** Every saved session in every language, newest first. Filter by `language` before showing. */
  recordings: Recording[];
  /** Saved recall events. Merge with progress/recallHistory before counting words back. */
  recalls: RecallEvent[];
  /** The language being shown. Empty string when there are no sessions. */
  language: string;
  /** Every language with sessions, most used first. */
  languages: string[];
  onLanguageChange: (language: string) => void;
  onOpen: (recording: Recording) => void;
}

const MEASURES: Measure[] = ['staying', 'pace', 'wordsBack'];

const ChosenSession: React.FC<{ point: ProgressPoint; measure: Measure; language: string; onOpen: (recording: Recording) => void }> = ({
  point, measure, language, onOpen,
}) => {
  const rec = point.session;
  const gist = [`${dayLabel(rec.id)}.`, valueSentence(measure, valueOf(point, measure), language), lostText(rec)].filter(Boolean).join(' ');
  return (
    <section aria-label="Chosen session" className="journey-latest">
      <span className="journey-latest-title">
        {sessionTitle(rec)} <span className="soft">{gist}</span>
      </span>
      <span className="journey-latest-strip">
        <AnswerStrip
          transcript={rec.transcription}
          gaps={rec.feedback.gaps}
          shape={rec.stripShape}
          lang={languageCode(rec.targetLanguage)}
          size="small"
        />
      </span>
      <a
        href={routeHref({ name: 'session', id: rec.id })}
        onClick={openOnPlainClick(() => onOpen(rec))}
        className="journey-open"
      >
        Open session<span className="sr-only">, {sessionTitle(rec).trim()}, {dayLabel(rec.id)}</span>
      </a>
    </section>
  );
};

/**
 * The same numbers as the chart, as a table for screen readers. Hidden from view. The wrapper does
 * the hiding: a table ignores the 1px width, so on its own it would widen the page on phones.
 */
const ChartTable: React.FC<{ points: readonly ProgressPoint[]; language: string }> = ({ points, language }) => (
  <div className="sr-only">
    <table>
      <caption>Your sessions in {language || 'this language'}, oldest first</caption>
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Topic</th>
          <th scope="col">Share of words in {language || 'the language'}</th>
          <th scope="col">Words a minute</th>
          <th scope="col">Words back by then</th>
        </tr>
      </thead>
      <tbody>
        {points.map(point => (
          <tr key={point.session.id}>
            <th scope="row">{dayLabel(point.at)}</th>
            <td>{sessionTitle(point.session)}</td>
            <td>{point.staying === null ? 'Not counted' : shortValue('staying', point.staying)}</td>
            <td>{point.pace === null ? 'Too short to say' : shortValue('pace', point.pace)}</td>
            <td>{point.wordsBack}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/**
 * The journey: one measure at a time over the chosen language and time, a headline that says what
 * the numbers show, and the chosen session with a way into its review.
 */
const JourneyChart: React.FC<JourneyChartProps> = ({ recordings, recalls, language, languages, onLanguageChange, onOpen }) => {
  const [measure, setMeasure] = useState<Measure>('staying');
  const [range, setRange] = useState<RangeKey>('all');
  const [chosenId, setChosenId] = useState<string | null>(null);
  const scaleId = useId();

  const allPoints = useMemo(() => progressPoints(recordings, recalls, language), [recordings, recalls, language]);
  // Worked out again when the sessions or the range change, so "the last 30 days" stays current.
  const from = useMemo(() => rangeStart(range, new Date()), [range, recordings]);
  const points = useMemo(() => withinRange(allPoints, from), [allPoints, from]);
  const inLanguage = useMemo(() => recordings.filter(rec => rec.targetLanguage === language), [recordings, language]);
  const skipped = useMemo(
    () => inLanguage.filter(rec => !hasMetrics(rec) && (!from || new Date(rec.id).toISOString() >= from)).length,
    [inLanguage, from],
  );

  const headline = headlineFor({ points, measure, language, range, skipped, sessionsInLanguage: inLanguage.length });

  // The latest session is chosen until another is.
  const foundIndex = points.findIndex(point => point.session.id === chosenId);
  const chosen = foundIndex === -1 ? points.length - 1 : foundIndex;
  const chosenPoint = points[chosen];

  const values = points.map(point => valueOf(point, measure));
  const notes = [skippedText(skipped), measure === 'pace' ? noPaceText(values.filter(value => value === null).length) : null]
    .filter((note): note is string => note !== null);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
      <Heading main={headline.main} detail={headline.detail} />

      {inLanguage.length > 0 && (
        <div className="chart-controls">
          <div role="group" aria-label="What to show" className="chart-tabs">
            {MEASURES.map(option => (
              <button
                key={option}
                type="button"
                className="chart-tab"
                aria-pressed={option === measure}
                onClick={() => setMeasure(option)}
              >
                {measureName(option, language)}
              </button>
            ))}
          </div>
          <div className="chart-filters">
            {languages.length > 1 && (
              <label className="chart-filter">
                Language
                <select value={language} onChange={event => { setChosenId(null); onLanguageChange(event.target.value); }}>
                  {languages.map(option => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            )}
            <label className="chart-filter">
              Time
              <select value={range} onChange={event => setRange(event.target.value as RangeKey)}>
                {RANGES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>
        </div>
      )}

      {points.length > 0 && (
        <section aria-label="Sessions over time" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <ChartBars
            points={points}
            measure={measure}
            language={language}
            chosen={chosen}
            onChoose={index => setChosenId(points[index]?.session.id ?? null)}
            describedBy={scaleId}
          />
          <div className="chart-notes">
            <Note id={scaleId}>{scaleText(measure, language, scaleMax(measure, values))}</Note>
            {notes.map(note => <Note key={note}>{note}</Note>)}
          </div>
          <ChartTable points={points} language={language} />
        </section>
      )}

      {recordings.length === 0 && (
        <Note large>
          Answer a question on <a href={routeHref({ name: 'practice' })} className="journey-open">Practice</a> to start.
        </Note>
      )}

      {chosenPoint && <ChosenSession point={chosenPoint} measure={measure} language={language} onOpen={onOpen} />}
    </div>
  );
};

export default JourneyChart;
