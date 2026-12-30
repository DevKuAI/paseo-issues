/** Makes the headings of a ticket smaller than those of the page around it, all alike: Paseo draws the sixth level paler than text. Fenced code is left alone. */
export function demote(markdown: string): string {
  let fence = "";
  return markdown
    .split("\n")
    .map((line) => {
      const mark = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
      if (mark && !fence) fence = mark;
      else if (mark && mark.startsWith(fence)) fence = "";
      return fence || mark ? line : line.replace(/^( {0,3})#{1,6}(?=\s)/u, "$1#####");
    })
    .join("\n");
}

/** "Dec 29, 09:05" in the device's time zone, with the year when it is not this one. */
export function shortTime(iso: string, locale: string, now = new Date()): string {
  const date = new Date(iso);
  const year = date.getFullYear() === now.getFullYear() ? {} : ({ year: "numeric" } as const);
  return new Intl.DateTimeFormat(locale, { ...year, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

export const fileSize = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const two = (value: number) => String(value).padStart(2, "0");
/** A time as the user types it, "2026-01-31 09:30", in the device's time zone. */
export const writeTime = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;

/** Reads a time that `writeTime` wrote, or a day alone; null when it is none, such as February 30. */
export function readTime(text: string): Date | null {
  const [, year, month, day, hour = "0", minute = "0"] = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2}):(\d{2}))?\s*$/u.exec(text) ?? [];
  if (!year) return null;
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  const same = date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day) && date.getHours() === Number(hour) && date.getMinutes() === Number(minute);
  return same ? date : null;
}
