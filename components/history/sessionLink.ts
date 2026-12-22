import type React from 'react';
import type { Recording } from '../../types';
import { dayLabel, sessionTitle } from '../../utils/sessions';

/**
 * A click handler for a link that opens a session. Plain clicks stay in the app; a middle click or
 * a modifier key still opens the link in a new tab.
 */
export const openOnPlainClick = (open: () => void) => (event: React.MouseEvent<HTMLAnchorElement>) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  open();
};

/** How many words got away, or null on older sessions that never saved them. */
export const lostCount = (rec: Recording) => rec.feedback.gaps?.length ?? null;

/** "One word got away." or "3 words got away." Null when it isn't known. */
export const lostText = (rec: Recording) => {
  const lost = lostCount(rec);
  if (lost === null) return null;
  if (lost === 0) return 'No words got away.';
  return lost === 1 ? 'One word got away.' : `${lost} words got away.`;
};

/** What a screen reader hears for a link to a session. */
export const sessionLinkLabel = (rec: Recording) =>
  [
    `${sessionTitle(rec).trim().replace(/[.!?。！？]+$/u, '')}, ${dayLabel(rec.id)}.`,
    `Score ${Math.round(rec.feedback.overallScore)}.`,
    lostText(rec),
    'Open the review.',
  ].filter(Boolean).join(' ');
