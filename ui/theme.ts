/**
 * Hue's colors and type sizes in one place. Colors point at the CSS variables in styles.css,
 * so a dark theme only has to change those variables.
 */
export const color = {
  bg: 'var(--bg)',
  ink: 'var(--ink)',
  muted: 'var(--muted)', // Small secondary text
  soft: 'var(--soft)', // Only the gray half of large headings
  quiet: 'var(--quiet)', // Quiet buttons
  track: 'var(--track)', // Empty part of a bar
  marigold: 'var(--marigold)', // A word that got away, and the recording panel
  marigoldSoft: 'var(--marigold-soft)', // A lost word inside running text
  onInk: 'var(--on-ink)',
  error: 'var(--error)',
} as const;

/** Type sizes from the design, as [font size, line height, letter spacing]. Phones use the smaller ones in styles.css. */
export const type = {
  display: { fontSize: 48, lineHeight: '53px', fontWeight: 500, letterSpacing: '-0.035em' },
  headline: { fontSize: 42, lineHeight: '47px', fontWeight: 500, letterSpacing: '-0.033em' },
  title: { fontSize: 21, lineHeight: '28px', fontWeight: 500, letterSpacing: '-0.015em' },
  lead: { fontSize: 24, lineHeight: '32px', fontWeight: 500, letterSpacing: '-0.02em' },
  large: { fontSize: 18, lineHeight: '26px' },
  body: { fontSize: 16, lineHeight: '24px' },
} as const;

/** Layout widths. Below `phone` the app uses the phone layout. */
export const layout = {
  phone: 760,
  menuWidth: 216,
} as const;
