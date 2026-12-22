import React from 'react';
import { Recording } from '../types';
import { Heading } from '../ui/parts';
import { dayLabel, sessionTitle } from '../utils/sessions';

// Owned by agent D. This is a plain placeholder so the app runs; replace it with the History design.

export interface HistoryScreenProps {
  /** Newest first. */
  recordings: Recording[];
  onOpen: (recording: Recording) => void;
}

const HistoryScreen: React.FC<HistoryScreenProps> = ({ recordings, onOpen }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
    <Heading main="Everything you've said." detail={recordings.length === 0 ? 'Nothing yet.' : undefined} />
    <ul style={{ listStyle: 'none' }}>
      {recordings.map(rec => (
        <li key={rec.id}>
          <button onClick={() => onOpen(rec)} className="t-title" style={{ padding: '15px 0', textAlign: 'left' }}>
            {sessionTitle(rec)} <span className="soft">{dayLabel(rec.id)}</span> <span className="num">{Math.round(rec.feedback.overallScore)}</span>
          </button>
        </li>
      ))}
    </ul>
  </div>
);

export default HistoryScreen;
