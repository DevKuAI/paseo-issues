/** Who wants to hear that tickets changed: the screens that are open on any client. */
const listeners = new Set<() => void>();

export const changed = (): void => listeners.forEach((listener) => listener());

export function onChange(signal: AbortSignal, listener: () => void): void {
  listeners.add(listener);
  signal.addEventListener("abort", () => listeners.delete(listener), { once: true });
}
