import React, { useEffect } from 'react';
import { ChallengeWord, ProficiencyLevel, Recording, ShownTopic, TopicToggle } from '../types';
import { Actions, ErrorText, Heading, Note, Pill, TextButton } from '../ui/parts';
import { useSpeech } from '../hooks/useSpeech';
import AnswerStrip from './AnswerStrip';
import { dayLabel, sessionTitle } from '../utils/sessions';
import { languageCode } from '../utils/languageCodes';
import { routeHref } from '../utils/route';
import './practice/practice.css';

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

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** "Two words got away." Old sessions have no saved gaps, so they get nothing. */
const lostWordsLine = (gapCount: number | undefined) => {
  if (gapCount === undefined) return null;
  if (gapCount === 0) return 'Nothing got away.';
  const count = NUMBER_WORDS[gapCount] ?? String(gapCount);
  return `${count} ${gapCount === 1 ? 'word' : 'words'} got away.`;
};

/** Listen reads the question aloud. Hidden when the device has no voice for the language. */
const ListenButton: React.FC<{ text: string; lang: string }> = ({ text, lang }) => {
  const { available, speaking, speak, stop } = useSpeech(lang);
  // New text (another topic, or the other language) stops whatever was being read.
  useEffect(() => stop, [stop, text]);
  if (!available) return null;
  return (
    <TextButton onClick={() => (speaking ? stop() : speak(text))}>
      {speaking ? 'Stop' : 'Listen'}
    </TextButton>
  );
};

/** The last session as a link to its review: day, strip, and a short line about it. */
const LastSession: React.FC<{ session: Recording; onOpen: (recording: Recording) => void }> = ({ session, onOpen }) => {
  const lost = lostWordsLine(session.feedback.gaps?.length);
  return (
    <section className="practice-last" aria-label="Last session">
      <a
        className="practice-last-link"
        href={routeHref({ name: 'session', id: session.id })}
        onClick={event => {
          // Plain clicks stay in the app; a middle click or a modifier still opens a new tab.
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpen(session);
        }}
      >
        <span className="muted">{dayLabel(session.id)}<span className="sr-only">,</span></span>
        <AnswerStrip
          transcript={session.transcription}
          gaps={session.feedback.gaps}
          lang={languageCode(session.targetLanguage)}
          size="small"
        />
        <span className="practice-last-line">
          {sessionTitle(session)}.
          {lost && <>{' '}<span className="soft">{lost}</span></>}
        </span>
      </a>
    </section>
  );
};

const PracticeScreen: React.FC<PracticeScreenProps> = ({
  topic, toggle, topicStatus, onDifferentTopic, words, wordsLang, targetLanguage, variety, stage,
  lastSession, onOpenSession, onStart, canStart, recordingsLeft, dailyLimit, nextResetAt, error,
}) => {
  const spokenText = [topic.prompt, ...topic.followUps].join(' ');
  const followUps = topic.followUps.join(' ');
  const resetTime = nextResetAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="practice">
      <div className="practice-top">
        {/* dir="auto" on the wrapper sets the heading's direction from its text, so Arabic reads right to left. */}
        <div dir="auto" lang={topic.lang}>
          <Heading lang={topic.lang} main={topic.prompt} detail={followUps || undefined} />
        </div>
        <Actions>
          {toggle && <TextButton onClick={toggle.onClick}>{toggle.label}</TextButton>}
          <ListenButton text={spokenText} lang={topic.lang} />
          <TextButton onClick={onDifferentTopic}>Different topic</TextButton>
        </Actions>
      </div>

      <div className="practice-middle">
        <section className="practice-words" aria-labelledby="practice-words-label">
          <p id="practice-words-label" className="muted">Words to reach for</p>
          {topicStatus === 'loading' && <Note>Finding a few words for this question.</Note>}
          {topicStatus === 'failed' && (
            <Note>Today's question didn't load in {targetLanguage}, so it's in English. You can still record your answer.</Note>
          )}
          {topicStatus === 'ready' && words.length > 0 && (
            <ul className="practice-word-list t-lead">
              {words.map(word => (
                <li key={word.word}>
                  <span lang={wordsLang} dir="auto">{word.word}</span>{' '}
                  <span className="soft">{word.meaning}</span>
                </li>
              ))}
            </ul>
          )}
          {topicStatus === 'ready' && words.length === 0 && <Note>No words for this question today.</Note>}
        </section>

        {lastSession && <LastSession session={lastSession} onOpen={onOpenSession} />}
      </div>

      <div className="practice-bottom">
        {error && <ErrorText style={{ flexBasis: '100%' }}>{error}</ErrorText>}
        <Pill className="practice-start" onClick={onStart} disabled={!canStart}>Start talking</Pill>
        <div className="practice-notes">
          <Note>Can't find a word? Say it in any language and keep going.</Note>
          <Note>
            {recordingsLeft > 0
              ? `${recordingsLeft} of ${dailyLimit} scored recordings left today.`
              : `You've used today's ${dailyLimit} recordings. More open at ${resetTime}.`}
          </Note>
        </div>
        <p className="practice-language muted">
          <strong>{targetLanguage}</strong>{variety ? ` (${variety})` : ''}, {stage}
        </p>
      </div>
    </div>
  );
};

export default PracticeScreen;
