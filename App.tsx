import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Screen, AIFeedback, Recording, ProficiencyLevel, Background, LocalizedTopic } from './types';
import { SCORING_VERSION, wordsPerMinute } from './utils/scoring';
import PromptScreen from './components/PromptScreen';
import RecordingScreen from './components/RecordingScreen';
import LoadingScreen from './components/LoadingScreen';
import FeedbackScreen from './components/FeedbackScreen';
import CompletionScreen from './components/CompletionScreen';
import DashboardScreen from './components/DashboardScreen';
import ProfileScreen from './components/ProfileScreen';
import OnboardingScreen from './components/OnboardingScreen';
import { evaluateSpeech, getLocalizedTopic } from './services/geminiService';
import { initDB, saveRecordingToDB, getRecordingsFromDB, clearAllRecordingsFromDB } from './services/db';
import { loadBackground, loadStage, normalizeStage, saveBackground, saveStage } from './utils/learner';
import { DAILY_RECORDING_LIMIT, getRecordingsLeftToday, nextUtcMidnight, utcDay } from './utils/dailyLimit';
import { topicForDay } from './prompts';
import { languageCode } from './utils/languageCodes';

const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>(Screen.Loading);
  const [feedback, setFeedback] = useState<AIFeedback | null>(null);
  const [transcription, setTranscription] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [pastRecordings, setPastRecordings] = useState<Recording[]>([]);
  // Old saved levels (Beginner, Intermediate, Expert) load as Understanding.
  const [proficiencyLevel, setProficiencyLevel] = useState<ProficiencyLevel>(loadStage);
  // Set in onboarding. People who onboarded before day 2 keep the defaults.
  const [background, setBackground] = useState<Background>(loadBackground);
  // Everyone gets the same topic each UTC day, written for their stage.
  const today = utcDay();
  // "Different topic" moves on one topic at a time. Remembered for this browser session and day.
  const skipKey = `hue-topic-skip:${today}`;
  const [topicSkip, setTopicSkip] = useState(() => Number(sessionStorage.getItem(skipKey)) || 0);
  const topic = useMemo(() => topicForDay(today, topicSkip), [today, topicSkip]);
  const handleDifferentTopic = () => {
    const next = topicSkip + 1;
    sessionStorage.setItem(skipKey, String(next));
    setTopicSkip(next);
  };
  const currentPrompt = topic.stages[proficiencyLevel].prompt;
  const followUps = topic.stages[proficiencyLevel].followUps;
  const [targetLanguage, setTargetLanguage] = useState<string>(() =>
    localStorage.getItem('hue-language') || 'Spanish'
  );
  // Today's question in the target language. The English version from prompts.ts is always there as a fallback.
  const [localized, setLocalized] = useState<LocalizedTopic | null>(null);
  const [topicStatus, setTopicStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [showEnglish, setShowEnglish] = useState(false);
  const topicKey = `${topic.id}|${proficiencyLevel}|${targetLanguage}|${background.variety}`;
  const topicKeyRef = useRef(topicKey);
  topicKeyRef.current = topicKey;

  useEffect(() => {
    const init = async () => {
      try {
        const storedName = localStorage.getItem('hue-username');
        setUserName(storedName);
        await initDB();
        const recordings = await getRecordingsFromDB();
        // Recordings saved before the relearner stages keep opening, with their old level mapped.
        const migrated = recordings.map(rec => ({ ...rec, proficiencyLevel: normalizeStage(rec.proficiencyLevel) }));
        setPastRecordings(migrated.sort((a, b) => new Date(b.id).getTime() - new Date(a.id).getTime()));
        setScreen(storedName ? Screen.Prompt : Screen.Onboarding);
      } catch {
        setScreen(Screen.Prompt);
      }
    };
    init();
  }, []);

  // A new topic, stage or language starts in the target language, except at Fragments, which starts in English.
  useEffect(() => {
    setLocalized(null);
    setTopicStatus('loading');
    setShowEnglish(proficiencyLevel === 'Fragments');
  }, [topicKey]);

  const fetchTopic = useCallback(async () => {
    const requestKey = topicKey;
    // Leave any scoring error in place: this runs every time the practice screen opens.
    try {
      const result = await getLocalizedTopic(topic.id, targetLanguage, proficiencyLevel, background);
      // A reply for a topic, stage or language the person has since left is ignored.
      if (topicKeyRef.current !== requestKey) return;
      setLocalized(result);
      setTopicStatus('ready');
    } catch {
      if (topicKeyRef.current !== requestKey) return;
      setLocalized(null);
      setTopicStatus('failed');
    }
  }, [topicKey, topic.id, targetLanguage, proficiencyLevel, background]);

  useEffect(() => {
    if (userName && screen === Screen.Prompt && topicStatus === 'loading') fetchTopic();
  }, [userName, screen, topicStatus, fetchTopic]);

  // What the screens show: the target-language version when it loaded and is chosen, otherwise English.
  const challengeWords = localized?.words ?? [];
  const canShowTarget = !!localized && targetLanguage !== 'English';
  const showingTarget = canShowTarget && !showEnglish;
  const shownTopic = showingTarget && localized
    ? { prompt: localized.prompt, followUps: localized.followUps, lang: languageCode(targetLanguage) }
    : { prompt: currentPrompt, followUps, lang: 'en' };
  const topicToggle = canShowTarget
    ? { label: showEnglish ? `Show in ${targetLanguage}` : 'Show in English', onClick: () => setShowEnglish(v => !v) }
    : undefined;

  const handleOnboardingComplete = (name: string, language: string, stage: ProficiencyLevel, story: Background) => {
    localStorage.setItem('hue-username', name);
    localStorage.setItem('hue-language', language);
    saveStage(stage);
    saveBackground(story);
    setUserName(name);
    setTargetLanguage(language);
    setProficiencyLevel(stage);
    setBackground(story);
    setScreen(Screen.Prompt);
  };

  // A variety belongs to one language, so picking another language clears it.
  const handleLanguageChange = (language: string) => {
    if (language === targetLanguage) return;
    localStorage.setItem('hue-language', language);
    setTargetLanguage(language);
    if (background.variety) {
      const updated = { ...background, variety: '' };
      saveBackground(updated);
      setBackground(updated);
    }
  };

  const handleRecordingComplete = useCallback(async (audioBlob: Blob, durationSeconds: number) => {
    setScreen(Screen.Loading);
    try {
      const result = await evaluateSpeech(audioBlob, targetLanguage, proficiencyLevel, topic.id, challengeWords.map(w => w.word), userName || 'User', background);
      if (result.transcription && result.feedback) {
        setFeedback(result.feedback);
        setTranscription(result.transcription);
        const newRecording: Recording = {
          id: new Date().toISOString(),
          prompt: currentPrompt,
          transcription: result.transcription,
          feedback: result.feedback,
          date: new Date().toLocaleString(),
          targetLanguage,
          challengeWords: challengeWords.map(w => w.word),
          proficiencyLevel,
          background,
          // Only saved when the server sent its counts. Nothing is guessed.
          ...(result.counts && {
            metrics: {
              durationSeconds,
              targetWords: result.counts.targetWords,
              otherWords: result.counts.otherWords,
              targetWordsPerMinute: wordsPerMinute(result.counts.targetWords, durationSeconds),
              onTopic: result.counts.onTopic,
              topicId: topic.id,
              scoringVersion: SCORING_VERSION,
            },
          }),
        };
        await saveRecordingToDB(newRecording);
        setPastRecordings(prev => [newRecording, ...prev]);
        setScreen(Screen.Feedback);
      } else {
        throw new Error("Incomplete AI response.");
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Failed to evaluate. Please try again.');
      setScreen(Screen.Prompt);
    }
  }, [topic.id, currentPrompt, targetLanguage, proficiencyLevel, background, challengeWords, userName]);

  const navigate = (s: Screen) => {
    setError(null);
    if (s === Screen.Prompt) { setFeedback(null); setTranscription(''); }
    setScreen(s);
  };

  // Read on every render so the count is fresh after each recording and after midnight UTC.
  const recordingsLeft = getRecordingsLeftToday();

  const renderScreen = () => {
    switch (screen) {
      case Screen.Onboarding:
        return <OnboardingScreen onComplete={handleOnboardingComplete} />;
      case Screen.Recording:
        return <RecordingScreen
          topic={shownTopic}
          toggle={topicToggle}
          challengeWords={challengeWords}
          wordsLang={languageCode(targetLanguage)}
          onRecordingComplete={handleRecordingComplete}
          onCancel={() => navigate(Screen.Prompt)}
        />;
      case Screen.Loading:
        return <LoadingScreen />;
      case Screen.Feedback:
        return feedback && <FeedbackScreen feedback={feedback} transcription={transcription} targetLanguage={targetLanguage} onContinue={() => navigate(Screen.Complete)} onRetry={() => navigate(Screen.Prompt)} />;
      case Screen.Complete:
        return feedback && <CompletionScreen feedback={feedback} onContinue={() => navigate(Screen.Prompt)} />;
      case Screen.Dashboard:
        return <DashboardScreen recordings={pastRecordings} onBack={() => navigate(Screen.Prompt)} />;
      case Screen.Profile:
        return <ProfileScreen
          proficiency={proficiencyLevel}
          setProficiency={(stage: ProficiencyLevel) => { saveStage(stage); setProficiencyLevel(stage); }}
          onBack={() => navigate(Screen.Prompt)}
          recordings={pastRecordings}
          setRecordings={setPastRecordings}
          userName={userName || 'Guest'}
        />;
      case Screen.Prompt:
      default:
        return <PromptScreen
          topic={shownTopic}
          topicTitle={topic.title}
          toggle={topicToggle}
          topicStatus={topicStatus}
          onDifferentTopic={handleDifferentTopic}
          onStartRecording={() => {
            if (getRecordingsLeftToday() <= 0) return;
            setError(null);
            setScreen(Screen.Recording);
          }}
          recordingsLeft={recordingsLeft}
          dailyLimit={DAILY_RECORDING_LIMIT}
          nextResetAt={nextUtcMidnight()}
          onNavigate={navigate}
          error={error}
          targetLanguage={targetLanguage}
          onLanguageChange={handleLanguageChange}
          challengeWords={challengeWords}
          wordsLang={languageCode(targetLanguage)}
          proficiencyLevel={proficiencyLevel}
          userName={userName || 'Guest'}
          recordings={pastRecordings}
        />;
    }
  };

  return (
    <div style={{ height: '100dvh', background: '#f5f5f5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 480, height: '100dvh', display: 'flex', flexDirection: 'column', background: '#fff', boxShadow: '0 0 0 1px #e5e7eb', overflow: 'hidden', position: 'relative' }}>
        {renderScreen()}
      </div>
    </div>
  );
};

export default App;
