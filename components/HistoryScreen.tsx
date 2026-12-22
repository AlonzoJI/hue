import React from 'react';
import { Recording } from '../types';
import { Heading, Note } from '../ui/parts';
import AnswerStrip from './AnswerStrip';
import SkillBars from './history/SkillBars';
import { openOnPlainClick, sessionLinkLabel } from './history/sessionLink';
import { dayLabel, sessionTitle } from '../utils/sessions';
import { languageCode } from '../utils/languageCodes';
import { routeHref } from '../utils/route';
import './history/history.css';

export interface HistoryScreenProps {
  /** Newest first. */
  recordings: Recording[];
  onOpen: (recording: Recording) => void;
}

const HistoryScreen: React.FC<HistoryScreenProps> = ({ recordings, onOpen }) => {
  if (recordings.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <Heading main="Nothing here yet." detail="Your sessions will show up here." />
        <Note large>
          Answer a question on <a href={routeHref({ name: 'practice' })} className="journey-open">Practice</a> to start.
        </Note>
      </div>
    );
  }

  const anyLost = recordings.some(rec => (rec.feedback.gaps?.length ?? 0) > 0);
  const count = recordings.length === 1 ? 'One session so far.' : `${recordings.length} sessions, newest first.`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
      <Heading
        main="Everything you've said."
        detail={anyLost ? 'Yellow marks the words that got away.' : count}
        style={{ maxWidth: 800 }}
      />
      <ul className="history-list">
        {recordings.map(rec => (
          <li key={rec.id}>
            <a
              href={routeHref({ name: 'session', id: rec.id })}
              onClick={openOnPlainClick(() => onOpen(rec))}
              aria-label={sessionLinkLabel(rec)}
              className="history-row"
            >
              <span className="history-title">
                {sessionTitle(rec)} <span className="soft">{dayLabel(rec.id)}</span>
              </span>
              <span className="history-strip">
                <AnswerStrip
                  transcript={rec.transcription}
                  gaps={rec.feedback.gaps}
                  shape={rec.stripShape}
                  lang={languageCode(rec.targetLanguage)}
                  size="row"
                />
              </span>
              <SkillBars feedback={rec.feedback} />
              <span className="history-score">{Math.round(rec.feedback.overallScore)}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default HistoryScreen;
