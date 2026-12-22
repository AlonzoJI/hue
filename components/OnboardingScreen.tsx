import React, { useState } from 'react';
import { Background, BACKGROUND_GAPS, BACKGROUND_ORIGINS, ProficiencyLevel, STAGES, VARIETY_MAX_LENGTH } from '../types';
import { DEFAULT_STAGE, GAP_LABELS, ORIGIN_LABELS, STAGE_DESCRIPTIONS, VARIETY_PATTERN, normalizeBackground } from '../utils/learner';
import { LANGUAGES } from '../utils/languages';
import { ChoiceList, Heading, Pill, PillChoices, TextButton, TextField } from '../ui/parts';

interface Props { onComplete: (name: string, language: string, stage: ProficiencyLevel, background: Background) => void; }

const TOTAL = 4;

const STEPS: [string, string][] = [
  ['What should we call you?', 'Your first name is fine.'],
  ['Which language are you getting back?', 'Pick the one you used to speak.'],
  ['How did you know it?', 'And how long since you spoke it regularly?'],
  ['Where are you with it now?', 'You can change this later in your profile.'],
];

const OnboardingScreen: React.FC<Props> = ({ onComplete }) => {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [lang, setLang] = useState<string>('Spanish');
  const [variety, setVariety] = useState('');
  const [origin, setOrigin] = useState<Background['origin'] | null>(null);
  const [gap, setGap] = useState<Background['gap'] | null>(null);
  const [level, setLevel] = useState<ProficiencyLevel>(DEFAULT_STAGE);
  const [done, setDone] = useState(false);

  const varietyIsValid = VARIETY_PATTERN.test(variety.trim());
  const canContinue = [name.trim().length > 0, !!lang && varietyIsValid, !!origin && !!gap, !!level][step];

  const next = () => {
    if (!canContinue) return;
    if (step < TOTAL - 1) {
      setStep(s => s + 1);
      return;
    }
    const background = normalizeBackground({ origin, gap, variety });
    setDone(true);
    setTimeout(() => onComplete(name.trim(), lang, level, background), 1800);
  };

  if (done) return (
    <main className="bare">
      <div className="bare-page" style={{ justifyContent: 'center' }}>
        <Heading
          main={`Welcome back to ${lang}, ${name.trim().split(' ')[0]}.`}
          detail="Your first topic is ready."
          className="fade-in"
        />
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
          <span className="muted">Step {step + 1} of {TOTAL}</span>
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
