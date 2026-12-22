import React, { useEffect, useState } from 'react';
import { Background, BACKGROUND_GAPS, BACKGROUND_ORIGINS, ProficiencyLevel, STAGES, VARIETY_MAX_LENGTH } from '../types';
import { DEFAULT_STAGE, GAP_LABELS, ORIGIN_LABELS, STAGE_DESCRIPTIONS, VARIETY_PATTERN, normalizeBackground } from '../utils/learner';
import { LANGUAGES } from '../utils/languages';
import { ChoiceList, Heading, Note, Pill, PillChoices, TextButton, TextField } from '../ui/parts';
import { useAccount } from '../account/AccountContext';
import AccountNoticeView from '../account/AccountNoticeView';
import { SignInChoices } from './profile/AccountSection';

/** Settings this device already has, from the account. Then only the name is asked. */
export interface KnownSettings { language: string; stage: ProficiencyLevel; background: Background }

interface Props {
  onComplete: (name: string, language: string, stage: ProficiencyLevel, background: Background) => void;
  known?: KnownSettings | null;
}

const STEPS: [string, string][] = [
  ['What should we call you?', 'Your first name is fine.'],
  ['Which language are you getting back?', 'Pick the one you used to speak.'],
  ['How did you know it?', 'And how long since you spoke it regularly?'],
  ['Where are you with it now?', 'You can change this later in your profile.'],
];

const OnboardingScreen: React.FC<Props> = ({ onComplete, known }) => {
  const { account } = useAccount();
  const [signingIn, setSigningIn] = useState(false);
  const TOTAL = known ? 1 : 4;
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [lang, setLang] = useState<string>('Spanish');
  const [variety, setVariety] = useState('');
  const [origin, setOrigin] = useState<Background['origin'] | null>(null);
  const [gap, setGap] = useState<Background['gap'] | null>(null);
  const [level, setLevel] = useState<ProficiencyLevel>(DEFAULT_STAGE);
  const [done, setDone] = useState(false);

  // Settings that arrive from the account mid-way leave only the name to ask.
  const hasKnown = !!known;
  useEffect(() => { if (hasKnown) setStep(0); }, [hasKnown]);

  const varietyIsValid = VARIETY_PATTERN.test(variety.trim());
  const canContinue = [name.trim().length > 0, !!lang && varietyIsValid, !!origin && !!gap, !!level][step];

  const next = () => {
    if (!canContinue) return;
    if (step < TOTAL - 1) {
      setStep(s => s + 1);
      return;
    }
    setDone(true);
    if (known) {
      setTimeout(() => onComplete(name.trim(), known.language, known.stage, known.background), 1800);
      return;
    }
    const background = normalizeBackground({ origin, gap, variety });
    setTimeout(() => onComplete(name.trim(), lang, level, background), 1800);
  };

  if (done) return (
    <main className="bare">
      <div className="bare-page" style={{ justifyContent: 'center' }}>
        <Heading
          main={`Welcome back to ${known?.language ?? lang}, ${name.trim().split(' ')[0]}.`}
          detail="Your first topic is ready."
          className="fade-in"
        />
      </div>
    </main>
  );

  // A returning person signs in first, and the account brings back everything but the name.
  if (signingIn && account.status !== 'signed-in') return (
    <main className="bare">
      <div className="bare-page">
        <div style={{ display: 'flex', alignItems: 'center', minHeight: 44 }}>
          <span className="logo">hue</span>
        </div>
        <Heading main="Welcome back." detail="Sign in and Hue brings back your language and stage." className="fade-in" />
        <div className="account" style={{ maxWidth: 720 }}>
          <AccountNoticeView />
          <SignInChoices />
        </div>
        <div style={{ marginTop: 'auto' }}>
          <TextButton onClick={() => setSigningIn(false)}>Back</TextButton>
        </div>
      </div>
    </main>
  );

  return (
    <main className="bare">
      <form
        className="bare-page"
        onSubmit={event => { event.preventDefault(); next(); }}
        aria-labelledby="onboarding-heading"
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, minHeight: 44 }}>
          <span className="logo">hue</span>
          {TOTAL > 1 && <span className="muted">Step {step + 1} of {TOTAL}</span>}
        </div>

        <Heading id="onboarding-heading" main={STEPS[step][0]} detail={STEPS[step][1]} key={step} className="fade-in" />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 32, maxWidth: 720 }}>
          {step === 0 && (
            <TextField
              label="Your name"
              placeholder="Jared"
              autoComplete="given-name"
              value={name}
              onChange={e => setName(e.target.value)}
              autoFocus
            />
          )}

          {step === 0 && known && (
            <Note>You're signed in. Your language, stage and background came back from your account.</Note>
          )}

          {step === 0 && !known && account.status === 'signed-out' && (
            <TextButton style={{ alignSelf: 'flex-start' }} onClick={() => setSigningIn(true)}>Already use Hue? Sign in</TextButton>
          )}

          {step === 1 && (
            <>
              <ChoiceList
                name="language"
                legend="Language"
                value={lang}
                onChange={setLang}
                options={LANGUAGES.map(language => ({ value: language, label: language }))}
              />
              <TextField
                label="Your variety (optional)"
                placeholder="Guatemalan, Andalusian, Québécois"
                value={variety}
                maxLength={VARIETY_MAX_LENGTH}
                onChange={e => setVariety(e.target.value)}
                invalid={!varietyIsValid}
                hintId="variety-note"
                hint={varietyIsValid
                  ? "Regional and family words won't be marked as mistakes."
                  : 'Use letters, spaces and simple punctuation only.'}
              />
            </>
          )}

          {step === 2 && (
            <>
              <ChoiceList<Background['origin']>
                name="origin"
                legend="Where it came from"
                value={origin}
                onChange={setOrigin}
                options={BACKGROUND_ORIGINS.map(id => ({ value: id, label: ORIGIN_LABELS[id] }))}
              />
              <PillChoices<Background['gap']>
                name="gap"
                legend="Years since you spoke it regularly"
                showLegend
                value={gap}
                onChange={setGap}
                options={BACKGROUND_GAPS.map(id => ({ value: id, label: GAP_LABELS[id] }))}
              />
            </>
          )}

          {step === 3 && (
            <ChoiceList<ProficiencyLevel>
              name="stage"
              legend="Where you are with it now"
              value={level}
              onChange={setLevel}
              options={STAGES.map(id => ({ value: id, label: id, detail: STAGE_DESCRIPTIONS[id] }))}
            />
          )}
        </div>

        <div style={{ marginTop: 'auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 24px' }}>
          <Pill type="submit" disabled={!canContinue}>{step === TOTAL - 1 ? 'Start' : 'Continue'}</Pill>
          {step > 0 && <TextButton onClick={() => setStep(s => s - 1)}>Back</TextButton>}
        </div>
      </form>
    </main>
  );
};

export default OnboardingScreen;
