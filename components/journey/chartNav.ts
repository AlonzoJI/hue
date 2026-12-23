// Moving the chosen bar with the keyboard. Every session can be reached, however many there are.

/** How far Page Up and Page Down move. */
export const PAGE_STEP = 10;

/** The index a key moves to, or null when the key does not move the choice. */
export const nextIndex = (current: number, key: string, count: number): number | null => {
  if (count === 0) return null;
  const last = count - 1;
  const clamp = (index: number) => Math.min(last, Math.max(0, index));
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return clamp(current - 1);
    case 'ArrowRight':
    case 'ArrowUp':
      return clamp(current + 1);
    case 'PageDown':
      return clamp(current - PAGE_STEP);
    case 'PageUp':
      return clamp(current + PAGE_STEP);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
};

/**
 * The session under a pointer `offset` pixels from the left of a plot `width` pixels wide, so a
 * press and drag can choose any session even when bars are thinner than a finger.
 */
export const indexAt = (offset: number, width: number, count: number): number | null => {
  if (count === 0 || width <= 0) return null;
  return Math.min(count - 1, Math.max(0, Math.floor((offset / width) * count)));
};
