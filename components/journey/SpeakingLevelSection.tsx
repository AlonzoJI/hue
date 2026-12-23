import React from 'react';
import { Recording } from '../../types';

export interface SpeakingLevelSectionProps {
  /** Every saved session in every language, newest first. */
  recordings: Recording[];
  /** The language being shown. Empty string when there are no sessions. */
  language: string;
}

/** Stub from the foundation commit. Agent B replaces it with the speaking level from progress/speakingLevel. */
const SpeakingLevelSection: React.FC<SpeakingLevelSectionProps> = () => null;

export default SpeakingLevelSection;
