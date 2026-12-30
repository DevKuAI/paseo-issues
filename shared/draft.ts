import { TYPES } from "./contracts";

/** The parts of a ticket as a session writes it. */
export type DraftParts = { title: string; content: string; context: string; type: string; project: string };

/**
 * A draft is Markdown that reads well as it is: Paseo gives a message to the first plugin that wants to
 * draw it, and that may be another than this one.
 */
const HEADINGS = ["对话上下文", "Conversation context"] as const;
export const contextHeading = (language: string): string => (/中文|chinese/iu.test(language) ? HEADINGS[0] : HEADINGS[1]);

/** The line under the title. */
const KIND = new RegExp("^\\s*\\*{0,2}`(" + TYPES.join("|") + ")`(?:\\s*·\\s*`([^`\\n]*)`)?\\*{0,2}\\s*$", "u");
const CONTEXT = new RegExp(`^#{1,6}\\s*\\**(?:${HEADINGS.join("|")})\\**\\s*[:：]?\\s*$`, "iu");

const line = (text: string) => text.replace(/<\/?[a-z]+>/gu, "").replace(/^\s*#+\s*|\*\*/gu, "").replace(/\s+/gu, " ").trim().slice(0, 255);
/** What stands in a tag, up to its last end: a long text may name the tag itself. */
const inside = (text: string, tag: string): string => {
  const from = text.indexOf(`<${tag}>`);
  const to = text.lastIndexOf(`</${tag}>`);
  return from >= 0 && to > from ? text.slice(from + tag.length + 2, to).trim() : "";
};

/**
 * The parts of an answer. The context is cut off first, whatever else is amiss: it is for the team, and must
 * not end up in the content. An agent may not keep to the form: then the first line is the title, and the
 * user sorts out the rest.
 */
export function partsOf(answer: string): DraftParts {
  const text = answer.trim();
  if (/<(?:title|content|context)>/u.test(text.split("\n", 1)[0] ?? "") || /^<context>/mu.test(text)) return tagsOf(text);
  const lines = text.split("\n");
  const at = lines.findIndex((one) => CONTEXT.test(one));
  const [said, known] = at < 0 ? [lines, []] : [lines.slice(0, at), lines.slice(at + 1)];
  const [first = "", ...rest] = said;
  const second = rest.findIndex((one) => one.trim());
  const kind = KIND.exec(rest[second] ?? "");
  return {
    title: line(first),
    content: (kind ? rest.slice(second + 1) : rest).join("\n").replace(/\n\s*-{3,}\s*$/u, "").trim(),
    context: known.join("\n").trim(),
    type: kind?.[1] ?? "",
    project: kind?.[2]?.trim() ?? "",
  };
}

/** The form that sessions were asked for before, each part in a tag of its own; an agent may still use it. */
function tagsOf(text: string): DraftParts {
  const at = /<\/content>\s*<context>/u.exec(text);
  const cut = at ? at.index + at[0].length - "<context>".length : text.indexOf("<context>");
  const [said, known] = cut < 0 ? [text, ""] : [text.slice(0, cut).trim(), text.slice(cut)];
  const head = said.split("<content>")[0] ?? "";
  const [first = "", ...rest] = said.split("\n");
  return {
    title: line(inside(head, "title")) || line(first),
    content: inside(said, "content") || rest.join("\n").trim(),
    context: inside(known, "context") || known.replace(/<\/?context>/gu, "").trim(),
    type: inside(head, "type"),
    project: inside(head, "project"),
  };
}

/** An answer from where the ticket begins, whatever the agent said first; null when there is none in it. */
export function draftText(answer: string): string | null {
  const at = answer.search(/^\s*(?:#\s+\S|<title>)/mu);
  return at < 0 ? null : answer.slice(at).trim();
}

/**
 * The parts of a message for the chat to show as a card; null for any other message. It has to begin as
 * asked: one that only speaks of a draft stays as it is.
 */
export function draftIn(message: string, writing: boolean): DraftParts | null {
  if (/^\s*<title>[^\n]*<\/title>\s*<type>/u.test(message)) return writing ? null : partsOf(message);
  const [first = "", ...rest] = message.trimStart().split("\n");
  if (!/^#\s+\S/u.test(first) || !KIND.test(rest.find((one) => one.trim()) ?? "")) return null;
  // A heading that is still being written may be that of the context.
  return partsOf(writing ? message.replace(/\n#{1,6}[^\n]*$/u, "") : message);
}
