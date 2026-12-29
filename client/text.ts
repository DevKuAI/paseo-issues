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
