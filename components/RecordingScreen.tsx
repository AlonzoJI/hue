import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRecorder } from '../hooks/useRecorder';
import { ChallengeWord, ShownTopic, TopicToggle } from '../types';
import { ErrorText, Pill, TextButton } from '../ui/parts';
import { LiveSound } from './recording/LiveSound';
import { formatClock } from './recording/level';
import './recording/recording.css';

export interface RecordingScreenProps {
  topic: ShownTopic;
  toggle?: TopicToggle;
  words: ChallengeWord[];
  wordsLang: string;
  targetLanguage: string;
  /** The audio and how long it ran, in seconds. */
  onRecordingComplete: (blob: Blob, durationSeconds: number) => void;
  /** Leaves without scoring. The audio is thrown away. */
  onCancel: () => void;
}

/** Space on a focused control belongs to that control, not to the shortcut. */
const isControl = (target: EventTarget | null) =>
  target instanceof Element
  && !!target.closest('button, a[href], input, textarea, select, summary, [contenteditable=""], [contenteditable="true"], [role="button"]');

const RecordingScreen: React.FC<RecordingScreenProps> = ({
  topic, toggle, words, wordsLang, targetLanguage, onRecordingComplete, onCancel,
}) => {
  const {
    isRecording, startRecording, stopRecording, cancelRecording, error, readLevel, readElapsedSeconds,
  } = useRecorder({ onRecordingComplete });
  const [seconds, setSeconds] = useState(0);
  // Set once the person finishes or cancels, so a second key or click does nothing.
  // Cancel still works after finishing, so a recording that never comes back can't trap anyone.
  const finishedRef = useRef(false);
  const cancelledRef = useRef(false);

  useEffect(() => { startRecording(); }, [startRecording]);
  // Start at the question, not wherever the practice page was scrolled to.
  useEffect(() => { window.scrollTo(0, 0); }, []);

  useEffect(() => {
    if (!isRecording) return;
    const update = () => setSeconds(Math.floor(readElapsedSeconds()));
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [isRecording, readElapsedSeconds]);

  const finish = useCallback(() => {
    if (!isRecording || finishedRef.current || cancelledRef.current) return;
    finishedRef.current = true;
    stopRecording();
  }, [isRecording, stopRecording]);

  const cancel = useCallback(() => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    cancelRecording();
    onCancel();
  }, [cancelRecording, onCancel]);

  // An error ends the attempt; "Try again" starts a new one that can be finished.
  useEffect(() => { if (error) finishedRef.current = false; }, [error]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
      } else if ((event.key === ' ' || event.code === 'Space') && !isControl(event.target)) {
        event.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancel, finish]);

  const followUps = topic.followUps.join(' ');

  return (
    <div className="rec fade-in">
      <main className="rec-main">
        <button type="button" className="rec-cancel" onClick={cancel}>Cancel</button>

        <div className="rec-question">
          <h1 lang={topic.lang} dir="auto" className="t-headline">
            {topic.prompt}
            {followUps && <>{' '}<span className="soft">{followUps}</span></>}
          </h1>
          {toggle && <TextButton onClick={toggle.onClick}>{toggle.label}</TextButton>}
        </div>

        {error && (
          <div>
            <ErrorText>{error}</ErrorText>
            <TextButton onClick={startRecording}>Try again</TextButton>
          </div>
        )}

        {words.length > 0 && (
          <ul className="rec-words t-lead" aria-label="Words to try">
            {words.map(item => <li key={item.word} lang={wordsLang} dir="auto">{item.word}</li>)}
          </ul>
        )}

        <p className="rec-tip t-large muted">
          Stuck on a word? Say it in any language, then go back to {targetLanguage}.
        </p>
      </main>

      <aside className="rec-panel" aria-label="Recording">
        <div className="rec-panel-inner">
          <p className="rec-timer">
            <span className="sr-only">Time so far </span>{formatClock(seconds)}
          </p>
          <LiveSound className="rec-bars" readLevel={readLevel} active={isRecording} />
          {!error && (
            <div className="rec-finish">
              <Pill onClick={finish} disabled={!isRecording} aria-keyshortcuts="Space">I'm done</Pill>
              <span className="rec-key-hint">or press space</span>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};

export default RecordingScreen;
