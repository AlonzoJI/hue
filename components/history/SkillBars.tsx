import React from 'react';
import type { AIFeedback } from '../../types';
import { SKILLS } from '../../utils/scoring';

const MAX_HEIGHT = 28;

/** Scores from 35 to 100 fill the bar, as in the design. Anything lower keeps a 2px stub so the bar stays visible. */
const barHeight = (score: number) =>
  Math.max(2, Math.min(MAX_HEIGHT, Math.round(((score - 35) / 65) * MAX_HEIGHT)));

/** Five small gray bars, one per skill. Decorative: the score beside them carries the meaning. */
const SkillBars: React.FC<{ feedback: AIFeedback }> = ({ feedback }) => (
  <span aria-hidden="true" className="history-skills">
    {SKILLS.map(skill => (
      <span key={skill} style={{ height: barHeight(feedback[skill]?.score ?? 0) }} />
    ))}
  </span>
);

export default SkillBars;
