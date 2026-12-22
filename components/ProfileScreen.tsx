import React, { useEffect, useState } from 'react';
import { Background, ProficiencyLevel, Recording, STAGES, VARIETY_MAX_LENGTH } from '../types';
import { STAGE_DESCRIPTIONS, VARIETY_PATTERN } from '../utils/learner';
import { LANGUAGES } from '../utils/languages';
import { ChoiceList, Heading, Note, Pill, TextButton, TextField } from '../ui/parts';
import AccountSection from './profile/AccountSection';
import DataSection from './profile/DataSection';
import { useAccount } from '../account/AccountContext';

interface Props {
  userName: string;
  targetLanguage: string;
  onLanguageChange: (language: string) => void;
  background: Background;
  onVarietyChange: (variety: string) => void;
  stage: ProficiencyLevel;
  onStageChange: (stage: ProficiencyLevel) => void;
  /** Every session for whoever is using Hue, newest first. */
  sessions: Recording[];
  onClearHistory: () => Promise<void>;
}

const ProfileScreen: React.FC<Props> = ({
  userName, targetLanguage, onLanguageChange, background, onVarietyChange, stage, onStageChange, sessions, onClearHistory,
}) => {
  const sessionCount = sessions.length;
  const signedIn = useAccount().account.status === 'signed-in';
  const [variety, setVariety] = useState(background.variety);
  const [confirmClear, setConfirmClear] = useState(false);
  const varietyIsValid = VARIETY_PATTERN.test(variety.trim());

  // A new language clears the saved variety, so the field follows it.
  useEffect(() => setVariety(background.variety), [background.variety]);

  const saveVariety = () => {
    if (varietyIsValid && variety.trim() !== background.variety) onVarietyChange(variety.trim());
  };

  const varietyText = background.variety ? ` (${background.variety})` : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 48, maxWidth: 760 }}>
      <Heading main={`${userName}.`} detail={`${targetLanguage}${varietyText}, ${stage}.`} />

      <section aria-labelledby="profile-language" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <Heading as="h2" size="title" id="profile-language" main="Language" />
        <div className="field">
          <label htmlFor="profile-language-select" className="muted">The language you're getting back</label>
          <select
            id="profile-language-select"
            className="field-input"
            value={targetLanguage}
            onChange={e => onLanguageChange(e.target.value)}
          >
            {LANGUAGES.map(language => <option key={language} value={language}>{language}</option>)}
          </select>
        </div>
        <TextField
          label="Your variety (optional)"
          placeholder="Guatemalan, Andalusian, Québécois"
          value={variety}
          maxLength={VARIETY_MAX_LENGTH}
          onChange={e => setVariety(e.target.value)}
          onBlur={saveVariety}
          onKeyDown={e => { if (e.key === 'Enter') saveVariety(); }}
          invalid={!varietyIsValid}
          hintId="profile-variety-note"
          hint={varietyIsValid
            ? "Regional and family words won't be marked as mistakes. Saved when you leave the field."
            : 'Use letters, spaces and simple punctuation only.'}
        />
      </section>

      <section aria-labelledby="profile-stage" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Heading as="h2" size="title" id="profile-stage" main="Where you are with it" detail="Questions and scores follow this." />
        <ChoiceList<ProficiencyLevel>
          name="profile-stage"
          legend="Where you are with it"
          value={stage}
          onChange={onStageChange}
          options={STAGES.map(id => ({ value: id, label: id, detail: STAGE_DESCRIPTIONS[id] }))}
        />
      </section>

      <AccountSection />

      <section aria-labelledby="profile-history" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Heading as="h2" size="title" id="profile-history" main="Practice history" />
        <Note>
          {sessionCount === 0
            ? 'No sessions saved yet.'
            : `${sessionCount} ${sessionCount === 1 ? 'session is' : 'sessions are'} saved ${signedIn ? 'in this browser and your account' : 'in this browser only'}.`}
        </Note>
        {sessionCount > 0 && (confirmClear ? (
          <div role="group" aria-label="Confirm clearing history" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p className="t-large">{signedIn ? "Delete every saved session, here and in your account? This can't be undone." : "Delete every saved session? This can't be undone."}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 24px' }}>
              <Pill size="md" onClick={async () => { await onClearHistory(); setConfirmClear(false); }}>Delete all sessions</Pill>
              <TextButton onClick={() => setConfirmClear(false)}>Keep them</TextButton>
            </div>
          </div>
        ) : (
          <TextButton style={{ alignSelf: 'flex-start' }} onClick={() => setConfirmClear(true)}>Clear practice history</TextButton>
        ))}
      </section>

      <DataSection sessions={sessions} />
    </div>
  );
};

export default ProfileScreen;
