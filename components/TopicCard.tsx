import React from 'react';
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
  promptSize?: number;
}

const TextButton: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button onClick={onClick} style={{
    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
    fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: C.blue,
  }}>{children}</button>
);

/** The question with its follow-ups, used on the practice and recording screens. */
export const TopicCard: React.FC<TopicCardProps> = ({ label, prompt, followUps, lang, toggle, promptSize = 20 }) => (
  <>
    <div style={{ marginBottom: 24 }}>
      <Label style={{ marginBottom: 10 }}>{label}</Label>
      <Card style={{ padding: '18px 16px' }}>
        <p lang={lang} style={{ fontSize: promptSize, fontWeight: 600, letterSpacing: '-0.4px', color: C.text, lineHeight: 1.35 }}>{prompt}</p>
        {toggle && (
          <div style={{ display: 'flex', gap: 16, marginTop: 12 }}>
            <TextButton onClick={toggle.onClick}>{toggle.label}</TextButton>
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
