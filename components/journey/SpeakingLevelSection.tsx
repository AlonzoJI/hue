import React, { useId, useMemo, useState } from 'react';
import { Recording } from '../../types';
import { Note, TextButton } from '../../ui/parts';
import { speakingLevelCopy } from './speakingLevelCopy';
import './speakingLevel.css';

export interface SpeakingLevelSectionProps {
  /** Every saved session in every language, newest first. */
  recordings: Recording[];
  /** The language being shown. Empty string when there are no sessions. */
  language: string;
}

/** A soft hyphen in the long name, so it can break on a phone where four names share the width. */
const withBreak = (level: string) => level.replace('Understanding', 'Under\u00ADstanding');

/**
 * The speaking level in the chosen language, the sessions behind it and what would move it.
 * Shows nothing when there are no sessions at all; the chart above already says so.
 */
const SpeakingLevelSection: React.FC<SpeakingLevelSectionProps> = ({ recordings, language }) => {
  const copy = useMemo(() => speakingLevelCopy(recordings, language), [recordings, language]);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const headingId = useId();
  if (!copy) return null;

  return (
    <section aria-labelledby={headingId} className="speaking-level">
      <h2 id={headingId} className="speaking-level-heading">
        {copy.heading.main} <span className="soft">{copy.heading.detail}</span>
      </h2>

      {copy.bar && (
        <div role="img" aria-label={copy.bar.label} className="speaking-level-bar">
          {copy.bar.segments.map(segment => (
            <span key={segment.level} className="speaking-level-track">
              <span className="speaking-level-fill" style={{ width: `${segment.fill * 100}%` }} />
            </span>
          ))}
          {copy.bar.segments.map(segment => (
            <span
              key={`${segment.level}-name`}
              className={['speaking-level-name', segment.current && 'is-current', segment.fill === 0 && 'is-ahead'].filter(Boolean).join(' ')}
            >
              {withBreak(segment.level)}
            </span>
          ))}
        </div>
      )}

      {copy.pending && <Note large>{copy.pending}</Note>}
      {copy.lines.map(line => <Note large key={line}>{line}</Note>)}

      {copy.basis.length > 0 && (
        <div className="speaking-level-basis">
          <h3 className="speaking-level-sub">{copy.basisTitle}</h3>
          <ul>
            {copy.basis.map(row => (
              <li key={row.id}>
                <span className="speaking-level-session">{row.topic}, <span className="muted">{row.day}</span></span>
                <span className="speaking-level-numbers muted">{row.numbers}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <TextButton
        className="speaking-level-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(value => !value)}
      >
        How Hue works this out
      </TextButton>
      <div id={panelId} hidden={!open} className="speaking-level-how">
        {copy.how.map(paragraph => <Note key={paragraph}>{paragraph}</Note>)}
      </div>
    </section>
  );
};

export default SpeakingLevelSection;
