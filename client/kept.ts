import { useCallback, useState } from "react";

/**
 * What the user typed or chose, for as long as the app runs. Paseo opens a screen anew each time, and a
 * dialog closes on a press beside it: neither may cost the user their words or their place.
 */
const kept = new Map<string, unknown>();

export const keep = (key: string, value: unknown): void => void kept.set(key, value);

/** Forgets everything whose key starts with `prefix`. */
export function forget(prefix: string): void {
  for (const key of [...kept.keys()]) if (key.startsWith(prefix)) kept.delete(key);
}

/** Reads a value once. */
export function take(key: string): unknown {
  const value = kept.get(key);
  kept.delete(key);
  return value;
}

/** `useState` whose value is still there when the screen or dialog opens again. */
export function useKept<Value>(key: string, initial: Value): [Value, (next: Value | ((now: Value) => Value)) => void] {
  const read = () => (kept.has(key) ? (kept.get(key) as Value) : initial);
  const [value, setValue] = useState(read);
  const change = useCallback(
    (next: Value | ((now: Value) => Value)) => {
      const now = typeof next === "function" ? (next as (now: Value) => Value)(read()) : next;
      kept.set(key, now);
      setValue(() => now);
    },
    // `read` is the same for the same key, but for an `initial` that only matters before the first change.
    [key],
  );
  return [value, change];
}
