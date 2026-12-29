import type { Draft } from "../shared/contracts";
import { fail } from "./connection";
import type { Paseo } from "./sessions";

/** Texts that agents were asked to write, by what they are for. They live as long as the plugin does. */
const drafts = new Map<string, Draft>();

export const draftOf = (key: string): Draft | null => drafts.get(key) ?? null;
export const forget = (key: string): void => void drafts.delete(key);

/** Asks a session for a text, and returns while it writes. A session in the middle of a turn is left alone. */
export function ask(paseo: Paseo, session: { agentId: string; status: string | null }, key: string, prompt: string): void {
  if (drafts.get(key)?.state === "writing") return;
  // After a restart of the daemon a session is closed until it is spoken to.
  if (session.status !== "idle" && session.status !== "closed") return fail("agent_busy");
  drafts.set(key, { state: "writing", text: "" });
  void paseo.agents
    .ref(session.agentId)
    .run(prompt)
    .then(
      ({ status, lastMessage }) => (status === "idle" && lastMessage ? { state: "written" as const, text: lastMessage } : { state: "failed" as const, text: "" }),
      () => ({ state: "failed" as const, text: "" }),
    )
    .then((draft) => drafts.set(key, draft));
}
