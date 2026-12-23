import React, { useMemo } from 'react';
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, type ChartOptions } from 'chart.js';
import { Line } from 'react-chartjs-2';
import { Recording } from '../../types';
import { Heading, Note } from '../../ui/parts';
import AnswerStrip from '../AnswerStrip';
import { lostText, openOnPlainClick } from '../history/sessionLink';
import { dayLabel, sessionTitle } from '../../utils/sessions';
import { languageCode } from '../../utils/languageCodes';
import { routeHref } from '../../utils/route';
import '../history/history.css';
import type { RecallEvent } from '../../progress/progress';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip);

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

/** Reads a color or font from the CSS variables, so the chart follows the same theme as the page. */
const cssVar = (name: string, fallback: string) => {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};

const scoreOf = (rec: Recording) => Math.round(rec.feedback.overallScore);

const headingFor = (recordings: Recording[]): { main: string; detail: string } => {
  if (recordings.length === 0) return { main: 'Nothing to show yet.', detail: 'Your scores show up here after two sessions.' };
  if (recordings.length === 1) return { main: 'One session so far.', detail: 'After one more, you can see your scores over time.' };
  const first = scoreOf(recordings[recordings.length - 1]);
  const latest = scoreOf(recordings[0]);
  const detail = first === latest
    ? `Your overall score is ${latest}, the same as your first.`
    : `Your overall score went from ${first} in your first to ${latest} in your latest.`;
  return { main: `${recordings.length} sessions so far.`, detail };
};

const ScoreChart: React.FC<{ recordings: Recording[] }> = ({ recordings }) => {
  const oldestFirst = useMemo(() => [...recordings].reverse(), [recordings]);

  const { data, options } = useMemo(() => {
    const ink = cssVar('--ink', '#1a1a1a');
    const muted = cssVar('--muted', '#6b6b6b');
    const track = cssVar('--track', '#ececea');
    const bg = cssVar('--bg', '#ffffff');
    const font = { family: cssVar('--font', 'Geist, system-ui, sans-serif'), size: 13 };

    const data = {
      labels: oldestFirst.map(rec => dayLabel(rec.id)),
      datasets: [{
        label: 'Overall score',
        data: oldestFirst.map(scoreOf),
        borderColor: ink,
        borderWidth: 2,
        pointBackgroundColor: ink,
        pointBorderColor: ink,
        pointRadius: oldestFirst.length > 30 ? 0 : 3,
        pointHoverRadius: 5,
        fill: false,
        tension: 0,
      }],
    };

    const options: ChartOptions<'line'> = {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: ink,
          titleColor: bg,
          bodyColor: bg,
          titleFont: font,
          bodyFont: font,
          displayColors: false,
          cornerRadius: 0,
          callbacks: {
            title: items => sessionTitle(oldestFirst[items[0].dataIndex]),
            label: item => `${item.label}. Score ${item.formattedValue}`,
          },
        },
      },
      scales: {
        y: {
          min: 0,
          max: 100,
          border: { display: false },
          ticks: { color: muted, font, stepSize: 25 },
          grid: { color: track },
        },
        x: {
          border: { display: false },
          ticks: { color: muted, font, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
          grid: { display: false },
        },
      },
    };
    return { data, options };
  }, [oldestFirst]);

  const first = scoreOf(oldestFirst[0]);
  const latest = scoreOf(oldestFirst[oldestFirst.length - 1]);

  return (
    <section aria-label="Overall score over time" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div
        className="journey-chart"
        role="img"
        aria-label={`Line chart of your overall score in ${oldestFirst.length} sessions, from ${first} in the first to ${latest} in the latest.`}
      >
        <Line data={data} options={options} />
      </div>
      <Note style={{ maxWidth: 680 }}>
        Each point is one session's overall score out of 100, the average of your five skills. Your first
        session is on the left and your latest on the right.
      </Note>
    </section>
  );
};

const LatestSession: React.FC<{ recording: Recording; onOpen: (recording: Recording) => void }> = ({ recording, onOpen }) => {
  const gist = [`${dayLabel(recording.id)}.`, lostText(recording) ?? `Score ${scoreOf(recording)}.`].join(' ');
  return (
    <section aria-label="Latest session" className="journey-latest">
      <span className="journey-latest-title">
        {sessionTitle(recording)} <span className="soft">{gist}</span>
      </span>
      <span className="journey-latest-strip">
        <AnswerStrip
          transcript={recording.transcription}
          gaps={recording.feedback.gaps}
          shape={recording.stripShape}
          lang={languageCode(recording.targetLanguage)}
          size="small"
        />
      </span>
      <a
        href={routeHref({ name: 'session', id: recording.id })}
        onClick={openOnPlainClick(() => onOpen(recording))}
        className="journey-open"
      >
        Open session
      </a>
    </section>
  );
};

/** Stub from the foundation commit: the old score chart, filtered to one language. Agent A replaces it. */
const JourneyChart: React.FC<JourneyChartProps> = ({ recordings: all, language, onOpen }) => {
  const recordings = useMemo(() => all.filter(rec => rec.targetLanguage === language), [all, language]);
  const heading = headingFor(recordings);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
      <Heading main={heading.main} detail={heading.detail} />
      {recordings.length >= 2 && <ScoreChart recordings={recordings} />}
      {recordings.length === 0 && (
        <Note large>
          Answer a question on <a href={routeHref({ name: 'practice' })} className="journey-open">Practice</a> to start.
        </Note>
      )}
      {recordings.length > 0 && <LatestSession recording={recordings[0]} onOpen={onOpen} />}
    </div>
  );
};

export default JourneyChart;
