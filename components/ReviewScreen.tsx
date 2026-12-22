import React from 'react';
import { Recording, ScreenAction } from '../types';
import FeedbackScreen from './FeedbackScreen';

// Owned by agent C. This placeholder shows the old review so the app runs; replace it with the Review design.

export interface ReviewScreenProps {
  recording: Recording;
  /** True right after scoring, false when opened from History or Journey. */
  isNew: boolean;
  primary: ScreenAction;
  secondary?: ScreenAction;
}

const ReviewScreen: React.FC<ReviewScreenProps> = ({ recording, primary, secondary }) => (
  <FeedbackScreen
    feedback={recording.feedback}
    transcription={recording.transcription}
    targetLanguage={recording.targetLanguage}
    onContinue={primary.onClick}
    onRetry={(secondary ?? primary).onClick}
  />
);

export default ReviewScreen;
