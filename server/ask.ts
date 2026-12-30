import type { Draft } from "../shared/contracts";
import { fail } from "./connection";
import type { Paseo } from "./sessions";

/** Texts that agents were asked to write, by what they are for. They live as long as the plugin does. */
const drafts = new Map<string, Draft>();

export const draftOf = (key: string): Draft | null => drafts.get(key) ?? null;
export const forget = (key: string): void => void drafts.delete(key);

let own: Paseo | undefined;
/** The plugin's own client: a handler's ends with its call, since Paseo 0.23. Before there is none, and none is needed. */
export const waitWith = (paseo: Paseo | undefined): void => void (own = paseo);

/** Asks a session for a text, as the user who called, and returns while it writes. A session in the middle of a turn is left alone. */
export async function ask(paseo: Paseo, session: { agentId: string; status: string | null }, key: string, prompt: string): Promise<void> {
  if (drafts.get(key)?.state === "writing") return;
  // After a restart of the daemon a session is closed until it is spoken to.
  if (session.status !== "idle" && session.status !== "closed") return fail("agent_busy");
  drafts.set(key, { state: "writing", text: "" });
  try {
    await paseo.agents.ref(session.agentId).send(prompt);
  } catch (error) {
    drafts.set(key, { state: "failed", text: "" });
    throw error;
  }
  void (own ?? paseo).agents
    .ref(session.agentId)
    .waitForFinish()
    .then(
      ({ status, lastMessage }) => (status === "idle" && lastMessage ? { state: "written" as const, text: lastMessage } : { state: "failed" as const, text: "" }),
      () => ({ state: "failed" as const, text: "" }),
    )
    .then((draft) => drafts.set(key, draft));
}
