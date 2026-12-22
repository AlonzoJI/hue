import React, { useEffect, useRef } from 'react';
import { barLayout, levelFromRms } from './level';

const HISTORY = 240; // More bars than any panel shows, so a resize never runs out.
const STEP_MS = 80; // A new bar every 80 ms: about three seconds of voice across the panel.
const CALM_STEP_MS = 250; // With reduced motion the meter changes four times a second and nothing scrolls.

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

/**
 * Live bars drawn from the real microphone level. The newest bar is on the right.
 * Drawn into a canvas from an animation frame, so React does not re-render while it moves.
 */
export const LiveSound: React.FC<{
  /** Current microphone RMS from 0 to 1. */
  readLevel: () => number;
  active: boolean;
  className?: string;
}> = ({ readLevel, active, className }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readRef = useRef(readLevel);
  readRef.current = readLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const history = new Float32Array(HISTORY);
    let head = 0; // Index of the bar being filled now.
    let size = { width: 0, height: 0, ink: '#1a1a1a' };
    let calm = window.matchMedia(reducedMotionQuery).matches;
    let frame = 0;
    let stepStartedAt = performance.now();
    let lastCalmDraw = 0;

    const push = (level: number) => {
      head = (head + 1) % HISTORY;
      history[head] = level;
    };
    const barAt = (age: number) => history[(head - age + HISTORY * 2) % HISTORY];

    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * ratio));
      canvas.height = Math.max(1, Math.round(rect.height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      size = { width: rect.width, height: rect.height, ink: getComputedStyle(canvas).color || '#1a1a1a' };
    };

    const gapFor = (width: number) => (width < 320 ? 3 : 5);
    const pitchFor = (width: number) => (width < 320 ? 7 : 9.5);

    /** Rolling bars. `progress` (0 to 1) slides them left smoothly between steps. */
    const drawWave = (progress: number) => {
      const { width, height, ink } = size;
      const gap = gapFor(width);
      const { count, barWidth } = barLayout(width, gap, pitchFor(width));
      const pitch = barWidth + gap;
      const minHeight = Math.max(3, height * 0.04);
      const middle = height / 2;
      context.clearRect(0, 0, width, height);
      context.fillStyle = ink;
      context.save();
      context.beginPath();
      context.rect(0, 0, width, height);
      context.clip();
      // The newest bar slides in from the right edge while the oldest slides out on the left.
      for (let age = 0; age <= count; age++) {
        const x = width - barWidth - (age - 1 + progress) * pitch;
        const barHeight = minHeight + (height - minHeight) * barAt(age);
        context.fillRect(x, middle - barHeight / 2, barWidth, barHeight);
      }
      context.restore();
    };

    /** A still meter: the bars stay put and fill in from the left as the voice gets louder. */
    const drawMeter = (level: number) => {
      const { width, height, ink } = size;
      const gap = gapFor(width);
      const { count, barWidth } = barLayout(width, gap, pitchFor(width));
      const barHeight = Math.max(6, height * 0.3);
      const top = (height - barHeight) / 2;
      const lit = Math.round(level * count);
      context.clearRect(0, 0, width, height);
      for (let i = 0; i < count; i++) {
        context.fillStyle = ink;
        context.globalAlpha = i < lit ? 1 : 0.18;
        context.fillRect(i * (barWidth + gap), top, barWidth, barHeight);
      }
      context.globalAlpha = 1;
    };

    let peak = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const level = active ? levelFromRms(readRef.current()) : 0;
      peak = Math.max(peak, level);
      if (calm) {
        if (now - lastCalmDraw < CALM_STEP_MS) return;
        lastCalmDraw = now;
        drawMeter(peak);
        peak = 0;
        return;
      }
      // The newest bar shows the loudest moment so far in its step, then a new one starts.
      history[head] = peak;
      let elapsed = now - stepStartedAt;
      if (elapsed >= STEP_MS) {
        const steps = Math.min(HISTORY, Math.floor(elapsed / STEP_MS));
        for (let i = 0; i < steps; i++) push(level);
        peak = level;
        stepStartedAt += steps * STEP_MS;
        elapsed = now - stepStartedAt;
      }
      drawWave(Math.min(1, elapsed / STEP_MS));
    };

    measure();
    if (calm) drawMeter(0); else drawWave(0);

    const observer = new ResizeObserver(() => {
      measure();
      if (calm) drawMeter(0); else drawWave(0);
    });
    observer.observe(canvas);

    const motion = window.matchMedia(reducedMotionQuery);
    const onMotionChange = () => { calm = motion.matches; lastCalmDraw = 0; };
    motion.addEventListener('change', onMotionChange);

    if (active) frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', onMotionChange);
    };
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Live sound of your voice"
      className={className}
    />
  );
};
