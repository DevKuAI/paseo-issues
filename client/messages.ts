import { defineTranslations, useTranslation } from "@getpaseo/plugin/client";
import { ERROR_CODES } from "../shared/contracts";
import en from "./locales/en.json";
import zhCN from "./locales/zh-CN.json";
import { shortTime } from "./text";

export const messages = defineTranslations({ resources: { en, "zh-CN": zhCN } });

/**
 * What a handler threw. Paseo wraps it, as "Request failed: bad_token requestType=... code=...", and
 * keeps the part for people in `userMessage`.
 */
function messageOf(error: unknown): string {
  const { userMessage } = Object(error) as { userMessage?: unknown };
  if (typeof userMessage === "string") return userMessage.replace(/^Request failed: /, "");
  return error instanceof Error ? error.message : String(error);
}
const codeOf = (error: unknown) => ERROR_CODES.find((item) => messageOf(error) === item);

/**
 * Runs a read so that a refusal, such as of a token taken back, replaces what was read before. Only
 * when the server could not be asked does the read fail and leave the last answer standing.
 */
export async function answer<Value>(read: () => Promise<Value>): Promise<{ value: Value; refused: null } | { value: null; refused: string }> {
  try {
    return { value: await read(), refused: null };
  } catch (error) {
    if (codeOf(error) === "unreachable") throw error;
    return { value: null, refused: messageOf(error) };
  }
}

/** `t`, with the words for a value of the server: one this version does not know is shown as it is. */
export function useWords() {
  const { t, locale } = useTranslation(messages);
  const word = (group: "status" | "type" | "priority" | "agent", value: string): string =>
    value in en[group] ? (t as (key: string) => string)(`${group}.${value}`) : value;
  /** "2 h 5 min": days and hours once it is long, since minutes then say nothing. */
  const time = (minutes: number): string => {
    const all = Math.round(minutes);
    const [days, hours] = [Math.floor(all / 1440), Math.floor(all / 60)];
    if (days) return t("times.days", { days, hours: hours % 24 });
    if (hours) return t("times.hours", { hours, minutes: all % 60 });
    return all ? t("times.minutes", { minutes: all }) : t("times.moment");
  };
  const problem = (error: unknown): string => {
    const code = codeOf(error);
    return code ? t(`error.${code}`) : messageOf(error);
  };
  return { t, word, time, when: (iso: string) => shortTime(iso, locale), problem };
}
