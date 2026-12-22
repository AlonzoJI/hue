import React, { useEffect } from 'react';
import { useSpeech } from '../hooks/useSpeech';
import { ChallengeWord } from '../types';
import { C, Label, Card, Chip } from './IOSFrame';

interface TopicCardProps {
  label: string;
  prompt: string;
  followUps: readonly string[];
  /** The language the text is shown in, for screen readers. */
  lang: string;
  /** Switches between the target language and English. Left out when there is nothing to switch to. */
  toggle?: { label: string; onClick: () => void };
  /** Shows Listen when the device has a voice for the language. Off on the recording screen, where the microphone would pick it up. */
  listenable?: boolean;
  onDifferentTopic?: () => void;
  promptSize?: number;
}

const TextButton: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button onClick={onClick} style={{
    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
    fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: C.blue,
  }}>{children}</button>
);

/** The question with its follow-ups, used on the practice and recording screens. */
export const TopicCard: React.FC<TopicCardProps> = ({ label, prompt, followUps, lang, toggle, listenable, onDifferentTopic, promptSize = 20 }) => {
  const speech = useSpeech(lang);
  const { stop } = speech;
  const showListen = listenable && speech.available;
  // New text (another topic, or the other language) stops whatever was being read.
  useEffect(() => stop, [stop, prompt]);

  const actions = [
    toggle && { label: toggle.label, onClick: toggle.onClick },
    showListen && {
      label: speech.speaking ? 'Stop' : 'Listen',
      onClick: () => speech.speaking ? speech.stop() : speech.speak([prompt, ...followUps].join(' ')),
    },
    onDifferentTopic && { label: 'Different topic', onClick: onDifferentTopic },
  ].filter(Boolean) as { label: string; onClick: () => void }[];

  return (
  <>
    <div style={{ marginBottom: 24 }}>
      <Label style={{ marginBottom: 10 }}>{label}</Label>
      <Card style={{ padding: '18px 16px' }}>
        <p lang={lang} style={{ fontSize: promptSize, fontWeight: 600, letterSpacing: '-0.4px', color: C.text, lineHeight: 1.35 }}>{prompt}</p>
        {actions.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', marginTop: 12 }}>
            {actions.map(action => <TextButton key={action.label} onClick={action.onClick}>{action.label}</TextButton>)}
          </div>
        )}
      </Card>
    </div>

    <div style={{ marginBottom: 24 }}>
      <Label style={{ marginBottom: 10 }}>Keep going</Label>
      <Card>
        {followUps.map((question, i) => (
          <p key={i} lang={lang} style={{
            padding: '12px 16px', fontSize: 15, color: C.textSec, lineHeight: 1.4,
            borderTop: i > 0 ? `1px solid ${C.divider}` : 'none',
          }}>{question}</p>
        ))}
      </Card>
    </div>
  </>
  );
};

/** Practice words, each with its English meaning. */
export const WordChips: React.FC<{ words: ChallengeWord[]; lang: string }> = ({ words, lang }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
    {words.map(w => (
      <Chip key={w.word}>
        <span lang={lang}>{w.word}</span>
        <span style={{ color: C.textMuted, fontWeight: 400, marginLeft: 6 }}>{w.meaning}</span>
      </Chip>
    ))}
  </div>
);

/** Reminds people they can switch languages when a word won't come. */
export const MixNote: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <p style={{ fontSize: 13, color: C.textSec, lineHeight: 1.45, ...style }}>
    If a word won't come, say it in any language and keep going.
  </p>
);
