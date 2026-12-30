import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { Draft } from "../shared/contracts";
import { fail } from "./connection";
import type { Paseo } from "./sessions";

/** Texts that agents were asked to write, by what they are for, and when they came. They live as long as the plugin does. */
const drafts = new Map<string, { draft: Draft; at: number }>();
const set = (key: string, draft: Draft): void => void drafts.set(key, { draft, at: Date.now() });

export const draftOf = (key: string): Draft | null => drafts.get(key)?.draft ?? null;
/** When it was written: another time is another text, even with the same words. */
export const writtenAt = (key: string): number => drafts.get(key)?.at ?? 0;
export const forget = (key: string): void => void drafts.delete(key);

/** What a session is writing, one text at a time: the answer to one request would be taken for that to another. */
type Request = { id: string; prompt: string; done(draft: Draft): void };
const busy = new Map<string, Request>();
const FAILED: Draft = { state: "failed", text: "" };

let own: Paseo | undefined;
/** The plugin's own client: a handler's ends with its call, since Paseo 0.23. Before there is none, and none is needed. */
export const waitWith = (paseo: Paseo | undefined): void => void (own = paseo);

/** How long the end of a turn, which says how it ended, may take to be told after the session came to rest. */
let grace = 0;
/** Hears how turns end. Without it a turn that was stopped looks like one that was finished. */
export function hearTurns(server: Pick<PluginServerContext, "addHook">): void {
  grace = 2_000;
  server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, { paseo }) => {
    const request = busy.get(agent.id);
    if (!request) return;
    const answer = await answerTo(paseo, agent.id, request, turnId);
    // Of an earlier turn: ours is still to come.
    if (!answer) return;
    request.done(outcome.kind === "completed" && answer.text ? { state: "written", text: answer.text } : FAILED);
  });
}

/**
 * What the session answered to a request, and to nothing else: the user may have gone on talking. The text is
 * empty when there is no answer, or the user spoke before it was there. null when the request is not among
 * what was said last, or not of this turn.
 */
async function answerTo(paseo: Paseo, agentId: string, { id, prompt }: Request, turnId: string | null = null): Promise<{ text: string } | null> {
  const { entries } = await paseo.agents.ref(agentId).timeline.refetch({ direction: "tail", limit: 200 });
  const from = entries.findLastIndex(({ item }) => item.type === "user_message" && (item.clientMessageId === id || item.messageId === id || item.text.trim() === prompt.trim()));
  // A long turn may have pushed the request out of the page; what is left is of it when nobody spoke since.
  if (from < 0 && entries.some(({ item }) => item.type === "user_message")) return null;
  const asked = entries[from]?.turnId;
  if (turnId && asked && asked !== turnId) return null;
  const rest = entries.slice(from + 1);
  const next = rest.findIndex(({ item }) => item.type === "user_message");
  // Said while the turn went on: what came before it is not the whole answer.
  if (next >= 0 && turnId && rest[next]?.turnId === turnId) return { text: "" };
  // The last message, which may come in pieces.
  let text = "";
  let last: string | undefined;
  for (const { item } of (next < 0 ? rest : rest.slice(0, next)).toReversed()) {
    if (text && (item.type !== "assistant_message" || item.messageId !== last)) break;
    if (item.type === "assistant_message") [text, last] = [item.text + text, item.messageId];
  }
  return { text: text.trim() };
}

/** For what the end of a turn does not tell: a session that failed, was closed or is on an older Paseo. */
async function waitFor(paseo: Paseo, agentId: string, request: Request): Promise<Draft> {
  for (;;) {
    const { status, lastMessage } = await paseo.agents.ref(agentId).waitForFinish();
    if (busy.get(agentId) !== request) return FAILED;
    if (status === "idle") {
      if (grace) await sleep(grace, undefined, { ref: false });
      if (busy.get(agentId) !== request) return FAILED;
      const answer = await answerTo(paseo, agentId, request).catch(() => ({ text: lastMessage ?? "" }));
      return answer?.text ? { state: "written", text: answer.text } : FAILED;
    }
    if (status !== "permission") return FAILED;
    // It goes on once the user has answered.
    await sleep(1_000, undefined, { ref: false });
  }
}

/** Asks a session for a text, as the user who called, and returns while it writes. A session in the middle of a turn is left alone. */
export async function ask(paseo: Paseo, session: { agentId: string; status: string | null }, key: string, prompt: string): Promise<void> {
  const { agentId, status } = session;
  if (draftOf(key)?.state === "writing") return;
  // After a restart of the daemon a session is closed until it is spoken to, and one that failed can be spoken to again.
  if (busy.has(agentId) || !["idle", "closed", "error"].includes(status ?? "")) return fail("agent_busy");
  const asked: Draft = { state: "writing", text: "" };
  const request: Request = {
    id: randomUUID(),
    prompt,
    done: (draft) => {
      if (busy.get(agentId) !== request) return;
      busy.delete(agentId);
      // Forgotten in the meantime, it is not wanted any more.
      if (draftOf(key) === asked) set(key, draft);
    },
  };
  busy.set(agentId, request);
  set(key, asked);
  try {
    await paseo.agents.ref(agentId).send(prompt, { messageId: request.id });
  } catch (error) {
    request.done(FAILED);
    throw error;
  }
  void waitFor(own ?? paseo, agentId, request).then(request.done, () => request.done(FAILED));
}
