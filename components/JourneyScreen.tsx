import React, { useEffect, useMemo, useState } from 'react';
import { Recording } from '../types';
import { languagesOf, type RecallEvent } from '../progress/progress';
import JourneyChart from './journey/JourneyChart';
import SpeakingLevelSection from './journey/SpeakingLevelSection';

export interface JourneyScreenProps {
  /** Newest first. */
  recordings: Recording[];
  /** Saved recall events for the signed-in or local owner. */
  recalls: RecallEvent[];
  onOpen: (recording: Recording) => void;
}

/** Holds the chosen language so the chart and the speaking level always show the same one. */
const JourneyScreen: React.FC<JourneyScreenProps> = ({ recordings, recalls, onOpen }) => {
  const languages = useMemo(() => languagesOf(recordings), [recordings]);
  const [chosen, setChosen] = useState<string | null>(null);
  const language = chosen && languages.includes(chosen) ? chosen : languages[0] ?? '';

  // Forget a choice whose sessions were all deleted.
  useEffect(() => {
    if (chosen && !languages.includes(chosen)) setChosen(null);
  }, [chosen, languages]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 56 }}>
      <JourneyChart
        recordings={recordings}
        recalls={recalls}
        language={language}
        languages={languages}
        onLanguageChange={setChosen}
        onOpen={onOpen}
      />
      <SpeakingLevelSection recordings={recordings} language={language} />
    </div>
  );
};

export default JourneyScreen;
