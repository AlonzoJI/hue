import React from 'react';
import { ChallengeWord, ProficiencyLevel, Recording, ShownTopic, TopicToggle } from '../types';
import { ErrorText, Heading, Note, Pill, Actions, TextButton } from '../ui/parts';

// Owned by agent A. This is a plain placeholder so the app runs; replace it with the Main and Phone design.

export interface PracticeScreenProps {
  topic: ShownTopic;
  topicTitle: string;
  toggle?: TopicToggle;
  topicStatus: 'loading' | 'ready' | 'failed';
  onDifferentTopic: () => void;
  words: ChallengeWord[];
  wordsLang: string;
  targetLanguage: string;
  variety: string; // Empty when none was given.
  stage: ProficiencyLevel;
  lastSession: Recording | null;
  onOpenSession: (recording: Recording) => void;
  onStart: () => void;
  /** False while the question is loading or when today's recordings are used up. */
  canStart: boolean;
  recordingsLeft: number;
  dailyLimit: number;
  nextResetAt: Date;
  error: string | null;
}

const PracticeScreen: React.FC<PracticeScreenProps> = ({
  topic, toggle, topicStatus, onDifferentTopic, words, wordsLang, targetLanguage, onStart, canStart,
  recordingsLeft, dailyLimit, nextResetAt, error,
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
    <Heading lang={topic.lang} main={topic.prompt} detail={topic.followUps.join(' ')} />
    <Actions>
      {toggle && <TextButton onClick={toggle.onClick}>{toggle.label}</TextButton>}
      <TextButton onClick={onDifferentTopic}>Different topic</TextButton>
    </Actions>
    {topicStatus === 'failed' && <Note>Today's question didn't load in {targetLanguage}, so it's in English. You can still record your answer.</Note>}
    {words.length > 0 && (
      <ul style={{ listStyle: 'none' }} className="t-lead">
        {words.map(w => <li key={w.word}><span lang={wordsLang}>{w.word}</span> <span className="soft">{w.meaning}</span></li>)}
      </ul>
    )}
    {error && <ErrorText>{error}</ErrorText>}
    <div><Pill onClick={onStart} disabled={!canStart}>Start talking</Pill></div>
    <Note>
      {recordingsLeft > 0
        ? `${recordingsLeft} of ${dailyLimit} scored recordings left today.`
        : `You've used today's ${dailyLimit} recordings. More open at ${nextResetAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`}
    </Note>
  </div>
);

export default PracticeScreen;
