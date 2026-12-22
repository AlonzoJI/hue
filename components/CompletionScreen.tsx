import React from 'react';
import { Heading, Note, Pill, TextButton } from '../ui/parts';
import { streakText } from '../utils/sessions';
import SignInOffer from './SignInOffer';

interface Props {
  streak: number;
  onJourney: () => void;
  onPractice: () => void;
}

/** After a review: the session is saved and the streak is shown plainly. */
const CompletionScreen: React.FC<Props> = ({ streak, onJourney, onPractice }) => (
  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 32 }}>
    <Heading main="Saved." detail={`${streakText(streak)}.`} className="fade-in" />
    <Note large style={{ maxWidth: 520 }}>A new topic opens each day. Your session is in History whenever you want to look back.</Note>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 24px' }}>
      <Pill onClick={onJourney}>See your journey</Pill>
      <TextButton onClick={onPractice}>Back to practice</TextButton>
    </div>
    <SignInOffer />
  </div>
);

export default CompletionScreen;
