/** A focus timer: optional, and the only one the app has (the bar's own BUSY timer quits the app). */
export interface FocusTimer {
  startMs: number;
  durationMs: number;
  /** When it was paused, or null while it runs. */
  pausedAtMs: number | null;
  /** Total time spent paused before the current pause. */
  pausedTotalMs: number;
}

export function startTimer(nowMs: number, durationMs: number): FocusTimer {
  return { startMs: nowMs, durationMs, pausedAtMs: null, pausedTotalMs: 0 };
}

export function elapsedMs(t: FocusTimer, nowMs: number): number {
  const end = t.pausedAtMs === null ? nowMs : t.pausedAtMs;
  return Math.max(0, Math.min(t.durationMs, end - t.startMs - t.pausedTotalMs));
}

export function remainingMs(t: FocusTimer, nowMs: number): number {
  return t.durationMs - elapsedMs(t, nowMs);
}

export function isDone(t: FocusTimer, nowMs: number): boolean {
  return remainingMs(t, nowMs) <= 0;
}

export function togglePause(t: FocusTimer, nowMs: number): FocusTimer {
  if (t.pausedAtMs === null) {
    return { ...t, pausedAtMs: nowMs };
  }
  return { ...t, pausedAtMs: null, pausedTotalMs: t.pausedTotalMs + (nowMs - t.pausedAtMs) };
}

/** Coffee left in the mug, 0..3: the cozy progress bar. Full when there is no timer. */
export function coffeeLevel(t: FocusTimer | null, nowMs: number): number {
  if (t === null) {
    return 3;
  }
  const left = remainingMs(t, nowMs) / t.durationMs;
  return Math.max(0, Math.min(3, Math.ceil(left * 3)));
}

/** Minutes left, rounded up: calm, no ticking seconds. */
export function minutesLeft(t: FocusTimer, nowMs: number): number {
  return Math.ceil(remainingMs(t, nowMs) / 60000);
}

/** The wheel moves the focus length in 5-minute steps, from 5 minutes to 3 hours. */
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 180;
export const STEP_MINUTES = 5;

export function nextDuration(current: number, direction: 1 | -1): number {
  const next = current + direction * STEP_MINUTES;
  return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, next));
}
