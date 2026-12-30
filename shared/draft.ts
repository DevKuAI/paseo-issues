/** The parts of a ticket as a session writes it, each in a tag of its own. */
export type DraftParts = { title: string; content: string; context: string; type: string; project: string };

const line = (text: string) => text.replace(/<\/?[a-z]+>/gu, "").replace(/^\s*#+\s*|\*\*/gu, "").replace(/\s+/gu, " ").trim().slice(0, 255);
/** What stands in a tag, up to its last end: a long text may name the tag itself. */
const inside = (text: string, tag: string): string => {
  const from = text.indexOf(`<${tag}>`);
  const to = text.lastIndexOf(`</${tag}>`);
  return from >= 0 && to > from ? text.slice(from + tag.length + 2, to).trim() : "";
};

/**
 * The parts of an answer. The context is cut off first, whatever else is amiss: it is for the team, and must
 * not end up in the content. An agent may not keep to the tags: then the first line is the title, and the
 * user sorts out the rest.
 */
export function partsOf(answer: string): DraftParts {
  const text = answer.trim();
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

/**
 * The parts of a message for the chat to show in place of the tags, while it is being written too; null for
 * any other message. It has to begin as asked: one that only speaks of the tags stays as it is.
 */
export function draftIn(message: string, writing: boolean): DraftParts | null {
  if (!/^\s*<title>[^\n]*<\/title>\s*<type>/u.test(message)) return null;
  if (!writing) return partsOf(message);
  // What is open is closed for now, and a tag that has only begun is left out.
  const text = message.replace(/<\/?[a-z]*$/u, "");
  const open = ["content", "context"].findLast((tag) => text.includes(`<${tag}>`));
  const parts = partsOf(open && !text.includes(`</${open}>`) ? `${text}</${open}>` : text);
  // Before its first word, partsOf would take the tags above for the content.
  return /<content>\s*[^\s<]/u.test(text) ? parts : { ...parts, content: "" };
}
