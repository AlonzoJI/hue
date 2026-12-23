import React, { useRef } from 'react';
import { valueOf, type Measure, type ProgressPoint } from '../../progress/progress';
import { dayLabel, sessionTitle } from '../../utils/sessions';
import { measureName, scaleMax, shortValue, valueSentence } from './chartCopy';
import { indexAt, nextIndex } from './chartNav';

interface Props {
  points: readonly ProgressPoint[];
  measure: Measure;
  language: string;
  chosen: number;
  onChoose: (index: number) => void;
  /** Id of the line that explains the scale, read after the chart's name. */
  describedBy: string;
}

/** Room for a bar per session up to this width, so a few sessions don't make huge bars. */
const MAX_COLUMN_PX = 78;

/** Room above the top line for the chosen value. Matches .chart-bars top in chart.css. */
const VALUE_ROOM_PX = 28;

/** Space between bars: wide for a few sessions, none once there are too many to tell apart. */
const gapFor = (count: number) => (count <= 24 ? 6 : count <= 60 ? 2 : count <= 120 ? 1 : 0);

/** The axis title above the chart, in plain words with the unit. */
const axisTitle = (measure: Measure, language: string) =>
  measure === 'staying' ? `Share of your words in ${language || 'the language'}`
    : measure === 'pace' ? `Words in ${language || 'the language'} a minute`
      : 'Words back, counted at each session';

const percentOf = (value: number, max: number) => Math.min(100, Math.max(0, (value / max) * 100));

/**
 * One bar per session, oldest on the left. Hover, tap or the arrow keys choose a session. Only the
 * chosen bar is in the tab order, so Tab moves past the chart in one step.
 */
const ChartBars: React.FC<Props> = ({ points, measure, language, chosen, onChoose, describedBy }) => {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const values = points.map(point => valueOf(point, measure));
  const max = scaleMax(measure, values);
  const count = points.length;
  const gap = gapFor(count);
  const chosenValue = values[chosen] ?? null;
  const chosenPercent = chosenValue === null ? 0 : percentOf(chosenValue, max);
  const frameWidth = count * MAX_COLUMN_PX;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const next = nextIndex(chosen, event.key, count);
    if (next === null) return;
    event.preventDefault();
    onChoose(next);
    buttons.current[next]?.focus();
  };

  // A finger can't hit a 2px bar, so pressing and dragging across the plot chooses by position.
  // Only for touch and pen: a mouse already chooses by hovering each bar.
  const chooseAt = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const index = indexAt(event.clientX - rect.left, rect.width, count);
    if (index !== null && index !== chosen) onChoose(index);
  };
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') return;
    chooseAt(event);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' || event.buttons === 0) return;
    chooseAt(event);
  };

  const first = points[0];
  const last = points[count - 1];

  return (
    <div className="chart">
      <p className="chart-axis-title" aria-hidden="true">{axisTitle(measure, language)}</p>
      <div className="chart-frame" style={{ maxWidth: `calc(var(--chart-gutter) + ${frameWidth}px)` }}>
        <div className="chart-gutter" aria-hidden="true">
          <span className="chart-tick chart-tick-top">{shortValue(measure, max)}</span>
          <span className="chart-tick chart-tick-bottom">0</span>
        </div>
        <div className="chart-plot">
          <div
            className="chart-bars"
            role="group"
            aria-label={`${measureName(measure, language)}, ${count} ${count === 1 ? 'session' : 'sessions'}. Use the left and right arrow keys to choose one.`}
            aria-describedby={describedBy}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            style={{ gap }}
          >
            {points.map((point, index) => {
              const value = values[index];
              const isChosen = index === chosen;
              const label = `${dayLabel(point.at)}, ${sessionTitle(point.session).trim().replace(/[.!?。！？]+$/u, '')}. ${valueSentence(measure, value, language)}`;
              return (
                <button
                  key={point.session.id}
                  ref={element => { buttons.current[index] = element; }}
                  type="button"
                  className="chart-column"
                  tabIndex={isChosen ? 0 : -1}
                  aria-pressed={isChosen}
                  aria-label={label}
                  onClick={() => onChoose(index)}
                  onMouseEnter={() => onChoose(index)}
                  onFocus={() => onChoose(index)}
                >
                  <span
                    className={['chart-bar', isChosen && 'chart-bar-chosen', value === null && 'chart-bar-missing'].filter(Boolean).join(' ')}
                    style={value === null ? undefined : { height: `max(3px, ${percentOf(value, max)}%)` }}
                  />
                </button>
              );
            })}
          </div>
          {count > 0 && (
            <span
              className="chart-value num"
              aria-hidden="true"
              style={{
                left: `clamp(0px, calc(${((chosen + 0.5) / count) * 100}% - 28px), calc(100% - 56px))`,
                bottom: `calc(${chosenPercent}% - ${(chosenPercent / 100) * VALUE_ROOM_PX}px + 7px)`,
              }}
            >
              {shortValue(measure, chosenValue)}
            </span>
          )}
        </div>
      </div>
      {first && last && (
        <div className="chart-dates muted" aria-hidden="true" style={{ maxWidth: frameWidth }}>
          <span>{dayLabel(first.at)}</span>
          {count > 1 && <span>{dayLabel(last.at)}</span>}
        </div>
      )}
    </div>
  );
};

export default ChartBars;
