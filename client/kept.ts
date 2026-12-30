import { useCallback, useState, useSyncExternalStore } from "react";

/**
 * What the user typed or chose, for as long as the app runs. Paseo opens a screen anew each time, and a
 * dialog closes on a press beside it: neither may cost the user their words or their place.
 */
const kept = new Map<string, unknown>();
/** Redraws whoever uses `useShared`. */
const redraws = new Set<() => void>();

export const keep = (key: string, value: unknown): void => void kept.set(key, value);

/** `keep` for what `useShared` shows. */
export function share(key: string, value: unknown): void {
  kept.set(key, value);
  for (const redraw of redraws) redraw();
}

/** Forgets everything whose key starts with `prefix`. */
export function forget(prefix: string): void {
  for (const key of [...kept.keys()]) if (key.startsWith(prefix)) kept.delete(key);
  for (const redraw of redraws) redraw();
}

export const peek = (key: string): unknown => kept.get(key);

/** Reads a value once. */
export function take(key: string): unknown {
  const value = kept.get(key);
  kept.delete(key);
  return value;
}

/** `useState` whose value is still there when the screen or dialog opens again. */
export function useKept<Value>(key: string, initial: Value): [Value, (next: Value | ((now: Value) => Value)) => void] {
  const read = () => (kept.has(key) ? (kept.get(key) as Value) : initial);
  const [state, setState] = useState(() => ({ key, value: read() }));
  // Under another key it is another value.
  const current = state.key === key ? state : { key, value: read() };
  if (current !== state) setState(current);
  const change = useCallback(
    (next: Value | ((now: Value) => Value)) => {
      const now = typeof next === "function" ? (next as (now: Value) => Value)(read()) : next;
      kept.set(key, now);
      setState({ key, value: now });
    },
    // `read` is the same for the same key, but for an `initial` that only matters before the first change.
    [key],
  );
  return [current.value, change];
}

const watch = (redraw: () => void) => {
  redraws.add(redraw);
  return () => void redraws.delete(redraw);
};

/**
 * `useKept` for what goes on when the screen is left, such as changes that are being sent: every screen
 * shows the same, also one that was opened meanwhile. Not for a draft, which is each screen's own.
 */
export function useShared<Value>(key: string, initial: Value): [Value, (next: Value | ((now: Value) => Value)) => void] {
  useSyncExternalStore(watch, () => kept.get(key));
  const read = () => (kept.has(key) ? (kept.get(key) as Value) : initial);
  const change = useCallback(
    (next: Value | ((now: Value) => Value)) => {
      kept.set(key, typeof next === "function" ? (next as (now: Value) => Value)(read()) : next);
      for (const redraw of redraws) redraw();
    },
    // As above.
    [key],
  );
  return [read(), change];
}
