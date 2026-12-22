/**
 * Turns microphone loudness into a bar height from 0 to 1.
 * Anything quieter than the noise floor counts as silence, so room hiss leaves the bars flat.
 */
export const NOISE_FLOOR_DB = -48;
export const LOUD_DB = -14;

export function levelFromRms(rms: number): number {
  if (!(rms > 0)) return 0;
  const db = 20 * Math.log10(rms);
  const share = (db - NOISE_FLOOR_DB) / (LOUD_DB - NOISE_FLOOR_DB);
  if (share <= 0) return 0;
  if (share >= 1) return 1;
  // A gentle curve keeps quiet sounds small and lets speech fill the panel.
  return share ** 1.4;
}

/** Seconds as m:ss, such as 0:07 or 12:30. */
export function formatClock(totalSeconds: number): string {
  const whole = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** How many bars fit in a width, and how wide each one is. */
export function barLayout(width: number, gap: number, pitch: number): { count: number; barWidth: number } {
  const count = Math.max(8, Math.floor((width + gap) / pitch));
  const barWidth = Math.max(1, (width - gap * (count - 1)) / count);
  return { count, barWidth };
}
