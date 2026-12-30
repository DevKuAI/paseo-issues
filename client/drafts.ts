import type { TicketFile } from "../shared/contracts";
import { forget, keep, peek, take } from "./kept";

const MAX_TITLE = 255;

/** With the picture of the session it is, if any: that one is not offered again while it is there. */
export type Chosen = TicketFile & { picture?: string };
/** The files of a draft. Uploads not submitted yet are their sender's alone, so they say whose they are. `pictured` is whether the session's pictures were brought. */
export type Attached = { owner: string; files: readonly Chosen[]; pictured: boolean };
/** What of it is `owner`'s: nothing when another account began it, on whatever client the account was changed. */
export const attachedOf = (kept: Attached | null, owner: string): Attached => (kept?.owner === owner ? kept : { owner, files: [], pictured: false });

/** What the user typed after /ticket, until the form for it opens. */
const givenKey = (id: string) => `given:${id}`;
type Given = { title: string; content: string; path: string | null };

/** Sets a text aside for the form that is about to open, and returns what tells it which. */
export function give(text: string, projectPath: string | null): string {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  if (text.trim()) keep(givenKey(id), { ...split(text), path: projectPath } satisfies Given);
  return id;
}

export function split(text: string): { title: string; content: string } {
  const [first = "", ...rest] = text.trim().split("\n");
  const title = first.trim();
  // A first line too long for a title stays whole in the content.
  return title.length > MAX_TITLE ? { title: `${title.slice(0, MAX_TITLE - 1)}…`, content: text.trim() } : { title, content: rest.join("\n").trim() };
}

/**
 * The keys under which a new ticket's draft is kept: one for each server and session, and the user's own.
 * A text given with /ticket becomes the user's own draft, or one beside it when they have begun another.
 */
export function openDraft(server: string, { agentId, given }: { agentId?: string; given?: string }): string {
  if (agentId) return `new:${server}:${agentId}:`;
  const own = `new:${server}:own:`;
  const beside = `new:${server}:${given}:`;
  const text = given ? (take(givenKey(given)) as Given | undefined) : undefined;
  if (!text) return given && peek(`${beside}title`) !== undefined ? beside : own;
  const key = peek(`${own}title`) || peek(`${own}content`) || (peek(`${own}files`) as Attached | undefined)?.files.length ? beside : own;
  forget(key);
  for (const [name, value] of Object.entries(text)) keep(`${key}${name}`, value);
  return key;
}
