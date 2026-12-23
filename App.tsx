import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Recording, ProficiencyLevel, Background, LocalizedTopic, ShownTopic, TopicToggle } from './types';
import { SCORING_VERSION, wordsPerMinute } from './utils/scoring';
import AppShell from './components/AppShell';
import PracticeScreen from './components/PracticeScreen';
import RecordingScreen from './components/RecordingScreen';
import LoadingScreen from './components/LoadingScreen';
import ReviewScreen from './components/ReviewScreen';
import CompletionScreen from './components/CompletionScreen';
import JourneyScreen from './components/JourneyScreen';
import HistoryScreen from './components/HistoryScreen';
import ProfileScreen from './components/ProfileScreen';
import OnboardingScreen from './components/OnboardingScreen';
import { evaluateSpeech, getLocalizedTopic } from './services/geminiService';
import { useAccount } from './account/AccountContext';
import { readLocalSettings, syncLearnerSettings, touchLocalSettings, writeCloudSettings, type LearnerSettings } from './account/learnerSettings';
import { supabase } from './lib/supabase';
import { useSessions } from './store/useSessions';
import SyncNotices from './sync/SyncNotices';
import { loadBackground, loadStage, normalizeBackground, saveBackground, saveStage } from './utils/learner';
import { DAILY_RECORDING_LIMIT, getRecordingsLeftToday, nextUtcMidnight, utcDay } from './utils/dailyLimit';
import { topicForDay } from './prompts';
import { languageCode } from './utils/languageCodes';
import { streakDays } from './utils/sessions';
import { Section, SECTION_LABELS, useHashRoute } from './utils/route';

/** Steps of a practice session. They sit on top of the current route and have no address of their own. */
type Flow =
  | { kind: 'none' }
  | { kind: 'recording' }
  | { kind: 'loading' }
  | { kind: 'review'; id: string }
  | { kind: 'complete' };

const NO_FLOW: Flow = { kind: 'none' };

const App: React.FC = () => {
  const { account } = useAccount();
  // Sessions for whoever is using Hue: this browser signed out, or the signed-in account.
  const { ready, sessions: pastRecordings, recalls, addSession, clearSessions, blocked } = useSessions(account);
  const [flow, setFlow] = useState<Flow>(NO_FLOW);
  const { route, go } = useHashRoute();
  const [error, setError] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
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
    setUserName(localStorage.getItem('hue-username'));
  }, []);

  // Language, stage and background follow the account. Signing in, or opening Hue signed in,
  // brings this browser and the account into line; the newer copy wins.
  const [knownSettings, setKnownSettings] = useState<LearnerSettings | null>(() => readLocalSettings());
  const signedInId = account.status === 'signed-in' ? account.userId : null;
  useEffect(() => {
    if (!signedInId || !supabase) return;
    let active = true;
    void syncLearnerSettings(supabase, signedInId).then(settings => {
      if (!active || !settings) return;
      setTargetLanguage(settings.language);
      setProficiencyLevel(settings.stage);
      setBackground(settings.background);
      setKnownSettings(settings);
    });
    return () => { active = false; };
  }, [signedInId]);

  /** Marks this browser's settings as the newest and, when signed in, sends them to the account. */
  const settingsChanged = () => {
    touchLocalSettings();
    const settings = readLocalSettings();
    setKnownSettings(settings);
    // A failed send is tried again the next time Hue opens, because this copy stays newer.
    if (settings && signedInId && supabase) void writeCloudSettings(supabase, signedInId, settings).catch(() => undefined);
  };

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

  const onPractice = route.name === 'practice' && flow.kind === 'none';
  useEffect(() => {
    if (userName && onPractice && topicStatus === 'loading') fetchTopic();
  }, [userName, onPractice, topicStatus, fetchTopic]);

  // What the screens show: the target-language version when it loaded and is chosen, otherwise English.
  const challengeWords = localized?.words ?? [];
  const canShowTarget = !!localized && targetLanguage !== 'English';
  const showingTarget = canShowTarget && !showEnglish;
  const shownTopic: ShownTopic = showingTarget && localized
    ? { prompt: localized.prompt, followUps: localized.followUps, lang: languageCode(targetLanguage) }
    : { prompt: currentPrompt, followUps, lang: 'en' };
  const topicToggle: TopicToggle | undefined = canShowTarget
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
    settingsChanged();
    go({ name: 'practice' });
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
    settingsChanged();
  };

  const handleVarietyChange = (variety: string) => {
    const updated = normalizeBackground({ ...background, variety });
    saveBackground(updated);
    setBackground(updated);
    settingsChanged();
  };

  const handleStageChange = (stage: ProficiencyLevel) => {
    saveStage(stage);
    setProficiencyLevel(stage);
    settingsChanged();
  };

  const handleClearHistory = clearSessions;

  const handleRecordingComplete = useCallback(async (audioBlob: Blob, durationSeconds: number) => {
    setFlow({ kind: 'loading' });
    try {
      const result = await evaluateSpeech(audioBlob, targetLanguage, proficiencyLevel, topic.id, challengeWords.map(w => w.word), userName || 'User', background);
      if (!result.transcription || !result.feedback) throw new Error('Incomplete AI response.');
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
      await addSession(newRecording);
      setFlow({ kind: 'review', id: newRecording.id });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Failed to evaluate. Please try again.');
      setFlow(NO_FLOW);
      go({ name: 'practice' });
    }
  }, [topic.id, currentPrompt, targetLanguage, proficiencyLevel, background, challengeWords, userName, go, addSession]);

  /** Menu links and in-app buttons: leave any session step and open the section. */
  const openSection = useCallback((section: Section) => {
    setError(null);
    setFlow(NO_FLOW);
    go({ name: section });
  }, [go]);

  const openSession = useCallback((rec: Recording) => {
    setFlow(NO_FLOW);
    go({ name: 'session', id: rec.id });
  }, [go]);

  // The back button leaves a review or the session-complete step too.
  useEffect(() => {
    const onHashChange = () => setFlow(current => (current.kind === 'review' || current.kind === 'complete') ? NO_FLOW : current);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Read on every render so the count is fresh after each recording and after midnight UTC.
  const recordingsLeft = getRecordingsLeftToday();
  const streak = streakDays(pastRecordings);

  // Which screen is showing, for the page title and for moving focus to its heading.
  const screenKey = !ready ? 'starting'
    : !userName ? 'onboarding'
    : flow.kind !== 'none' ? flow.kind
    : route.name === 'session' ? `session:${route.id}` : route.name;

  useEffect(() => {
    const titles: Record<string, string> = {
      onboarding: 'Welcome', recording: 'Recording', loading: 'Scoring', review: 'Review', complete: 'Saved',
      ...SECTION_LABELS,
    };
    const name = screenKey.startsWith('session:') ? 'Review' : titles[screenKey];
    document.title = name ? `${name} · Hue` : 'Hue';
    if (screenKey === 'starting') return;
    // Screen readers and keyboard users start at the new screen's main heading.
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('h1');
      if (!heading || heading.contains(document.activeElement)) return;
      // A field that took focus on purpose (the name on the first onboarding step) keeps it.
      if (document.activeElement?.matches('input, select, textarea')) return;
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [screenKey]);

  if (!ready) {
    // An older Hue in another tab holds the device store open. It opens as soon as that tab closes.
    return blocked
      ? <main style={{ padding: 32, maxWidth: 520 }}><p className="t-large">Hue is open in another tab. Close that tab and this one will open.</p></main>
      : null;
  }
  if (!userName) return (
    <OnboardingScreen
      onComplete={handleOnboardingComplete}
      known={account.status === 'signed-in' ? knownSettings : null}
    />
  );

  if (flow.kind === 'recording') {
    return <RecordingScreen
      topic={shownTopic}
      toggle={topicToggle}
      words={challengeWords}
      wordsLang={languageCode(targetLanguage)}
      targetLanguage={targetLanguage}
      onRecordingComplete={handleRecordingComplete}
      onCancel={() => setFlow(NO_FLOW)}
    />;
  }
  if (flow.kind === 'loading') return <LoadingScreen />;

  const renderContent = (): { active: Section | null; content: React.ReactNode } => {
    if (flow.kind === 'review') {
      const recording = pastRecordings.find(rec => rec.id === flow.id);
      if (recording) return {
        active: 'practice',
        content: <ReviewScreen
          key={recording.id}
          recording={recording}
          isNew
          primary={{ label: 'Done', onClick: () => setFlow({ kind: 'complete' }) }}
          secondary={{
            label: 'Try again',
            // Straight into a new recording of the same question, or back to Practice when none are left today.
            onClick: () => (getRecordingsLeftToday() > 0 ? setFlow({ kind: 'recording' }) : openSection('practice')),
          }}
        />,
      };
    }
    if (flow.kind === 'complete') return {
      active: 'practice',
      content: <CompletionScreen streak={streak} onJourney={() => openSection('journey')} onPractice={() => openSection('practice')} />,
    };

    switch (route.name) {
      case 'session': {
        const recording = pastRecordings.find(rec => rec.id === route.id);
        if (!recording) return { active: 'history', content: <HistoryScreen recordings={pastRecordings} onOpen={openSession} /> };
        return {
          active: 'history',
          content: <ReviewScreen
            key={recording.id}
            recording={recording}
            isNew={false}
            primary={{ label: 'Back to history', onClick: () => openSection('history') }}
            secondary={{ label: 'Practice', onClick: () => openSection('practice') }}
          />,
        };
      }
      case 'journey':
        return { active: 'journey', content: <JourneyScreen recordings={pastRecordings} recalls={recalls} onOpen={openSession} /> };
      case 'history':
        return { active: 'history', content: <HistoryScreen recordings={pastRecordings} onOpen={openSession} /> };
      case 'profile':
        return {
          active: 'profile',
          content: <ProfileScreen
            userName={userName}
            targetLanguage={targetLanguage}
            onLanguageChange={handleLanguageChange}
            background={background}
            onVarietyChange={handleVarietyChange}
            stage={proficiencyLevel}
            onStageChange={handleStageChange}
            sessions={pastRecordings}
            onClearHistory={handleClearHistory}
          />,
        };
      case 'practice':
      default:
        return {
          active: 'practice',
          content: <PracticeScreen
            topic={shownTopic}
            topicTitle={topic.title}
            toggle={topicToggle}
            topicStatus={topicStatus}
            onDifferentTopic={handleDifferentTopic}
            words={challengeWords}
            wordsLang={languageCode(targetLanguage)}
            targetLanguage={targetLanguage}
            variety={background.variety}
            stage={proficiencyLevel}
            lastSession={pastRecordings[0] ?? null}
            onOpenSession={openSession}
            onStart={() => {
              if (getRecordingsLeftToday() <= 0) return;
              setError(null);
              setFlow({ kind: 'recording' });
            }}
            canStart={topicStatus !== 'loading' && recordingsLeft > 0}
            recordingsLeft={recordingsLeft}
            dailyLimit={DAILY_RECORDING_LIMIT}
            nextResetAt={nextUtcMidnight()}
            error={error}
          />,
        };
    }
  };

  const { active, content } = renderContent();
  return (
    <AppShell active={active} streak={streak} onNavigate={openSection}>
      <SyncNotices />
      {content}
    </AppShell>
  );
};

export default App;
