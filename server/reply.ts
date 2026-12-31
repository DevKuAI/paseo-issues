import type { Draft } from "../shared/contracts";
import { ticketApi } from "./api";
import { REQUESTS } from "../shared/requests";
import { ask, draftOf, forget } from "./ask";
import { type Connection, fail } from "./connection";
import { PLACES, describe } from "./prompt";
import { type Paseo, labelOf, sessionsOf } from "./sessions";

const ASK = [
  `${REQUESTS.reply} Write the answer for the team, who have not seen the session.`,
  "Say what was done and why, how it was checked and with what result, what was not checked, and what is left or needs a decision. When the ticket asks a question, answer it first.",
  "Be brief: a reader should take it in within a minute. Say only what this session shows, and leave out passwords, tokens and personal data.",
  PLACES,
  "Do not change any files and do not use the ticket_ tools. Answer with that text alone, in Markdown and in the language of the ticket.",
].join("\n");

/** Of each session its own: two may be on one ticket. */
const keyOf = (connection: Connection, id: number, agentId: string) => `reply to ${labelOf(connection.url, id)} from ${agentId}`;

/** Asks a session of the ticket for the answer, and returns while it writes. */
export async function askForReply(paseo: Paseo, connection: Connection, id: number, agentId: string): Promise<void> {
  const ticket = await ticketApi(connection).ticket(id);
  if (ticket.status === "triage") return fail("unread");
  const session = (await sessionsOf(paseo, connection.url, id)).find((one) => one.agentId === agentId);
  if (!session) return fail("no_session");
  await ask(paseo, session, keyOf(connection, id, agentId), `${ASK}\n\nThe ticket as it is now:\n\n${describe(ticket)}`);
}

export const replyOf = (connection: Connection, id: number, agentId: string): Draft | null => draftOf(keyOf(connection, id, agentId));
export const forgetReply = (connection: Connection, id: number, agentId: string): void => forget(keyOf(connection, id, agentId));
