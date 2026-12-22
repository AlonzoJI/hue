import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Screen, AIFeedback, Recording, ProficiencyLevel, Background } from './types';
import PromptScreen from './components/PromptScreen';
import RecordingScreen from './components/RecordingScreen';
import LoadingScreen from './components/LoadingScreen';
import FeedbackScreen from './components/FeedbackScreen';
import CompletionScreen from './components/CompletionScreen';
import DashboardScreen from './components/DashboardScreen';
import ProfileScreen from './components/ProfileScreen';
import OnboardingScreen from './components/OnboardingScreen';
import { evaluateSpeech, getChallengeWords } from './services/geminiService';
import { initDB, saveRecordingToDB, getRecordingsFromDB, clearAllRecordingsFromDB } from './services/db';
import { loadBackground, loadStage, normalizeStage, saveBackground, saveStage } from './utils/learner';
import { DAILY_RECORDING_LIMIT, getRecordingsLeftToday, nextUtcMidnight, utcDay } from './utils/dailyLimit';
import { topicForDay } from './prompts';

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
  const topic = useMemo(() => topicForDay(today), [today]);
  const currentPrompt = topic.stages[proficiencyLevel].prompt;
  const followUps = topic.stages[proficiencyLevel].followUps;
  const [targetLanguage, setTargetLanguage] = useState<string>(() =>
    localStorage.getItem('hue-language') || 'Spanish'
  );
  const [challengeWords, setChallengeWords] = useState<string[]>([]);
  const [isLoadingWords, setIsLoadingWords] = useState<boolean>(false);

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

  const fetchWords = useCallback(async () => {
    setIsLoadingWords(true);
    // Leave any scoring error in place: this runs every time the practice screen opens.
    try {
      const words = await getChallengeWords(topic.id, targetLanguage, proficiencyLevel, background);
      setChallengeWords(words);
    } catch {
      setChallengeWords([]);
    } finally {
      setIsLoadingWords(false);
    }
  }, [topic.id, targetLanguage, proficiencyLevel, background]);

  useEffect(() => {
    if (userName && screen === Screen.Prompt) fetchWords();
  }, [currentPrompt, targetLanguage, proficiencyLevel, userName, screen, fetchWords]);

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

  const handleRecordingComplete = useCallback(async (audioBlob: Blob) => {
    setScreen(Screen.Loading);
    try {
      const result = await evaluateSpeech(audioBlob, targetLanguage, proficiencyLevel, topic.id, challengeWords, userName || 'User', background);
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
          challengeWords,
          proficiencyLevel,
          background,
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
        return <RecordingScreen prompt={currentPrompt} onRecordingComplete={handleRecordingComplete} onCancel={() => navigate(Screen.Prompt)} challengeWords={challengeWords} />;
      case Screen.Loading:
        return <LoadingScreen />;
      case Screen.Feedback:
        return feedback && <FeedbackScreen feedback={feedback} transcription={transcription} onContinue={() => navigate(Screen.Complete)} onRetry={() => navigate(Screen.Prompt)} />;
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
          prompt={currentPrompt}
          topicTitle={topic.title}
          followUps={followUps}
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
          isLoadingWords={isLoadingWords}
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
