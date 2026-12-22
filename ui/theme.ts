/**
 * Hue's colors for inline styles. They point at the CSS variables in styles.css, which also hold
 * the type sizes (.t-* classes), so a dark theme only has to change those variables.
 */
export const color = {
  bg: 'var(--bg)',
  ink: 'var(--ink)',
  muted: 'var(--muted)', // Small secondary text
  soft: 'var(--soft)', // Only the gray half of large headings
  quiet: 'var(--quiet)', // Quiet buttons
  track: 'var(--track)', // Empty part of a bar
  bar: 'var(--bar)', // Small skill bars in History
  marigold: 'var(--marigold)', // A word that got away, and the recording panel
  marigoldSoft: 'var(--marigold-soft)', // A lost word inside running text
  onInk: 'var(--on-ink)',
  error: 'var(--error)',
} as const;
