import type { RpcInput } from "@getpaseo/plugin";
import { type Ticket, type Work, type assignTicket, isWorkOf } from "../shared/contracts";
import { ticketApi } from "./api";
import { ask, draftOf, forget } from "./ask";
import { type Connection, fail } from "./connection";
import { isTicketBranch, pushBranch, stateOf } from "./git";
import { PLACES } from "./prompt";
import { type Paseo, isStarted, labelOf, sessionsOf } from "./sessions";

const ASK = [
  "This ticket goes to a colleague, who will carry on without having seen this session. Write the handover note.",
  "Cover what is done, what is left, decisions and their reasons, and what was checked with which result. Be brief and exact, and say what you are not sure of.",
  PLACES,
  "Do not change any files and do not use the ticket_ tools. Answer with the note alone, in the language of the ticket.",
].join("\n");

/** The sessions to hand over from, when the work on the ticket is the user's. */
async function sessionsFor(paseo: Paseo, connection: Connection, ticket: Ticket) {
  return isWorkOf(ticket, await ticketApi(connection).me()) ? sessionsOf(paseo, connection.url, ticket.id) : [];
}

/** The work on a ticket that is on this host: where the session started for it stands. null when there is none in Git. */
async function workOf(sessions: Awaited<ReturnType<typeof sessionsOf>>, { id, project }: Ticket): Promise<Work | null> {
  const session = sessions.find(isStarted);
  const state = session ? await stateOf(session.cwd) : null;
  // Only a branch made for this ticket is offered: another one, or the project's own, is not ours to push.
  return state && isTicketBranch(state.branch, id) && state.branch !== project.default_branch ? state : null;
}

export async function prepare(paseo: Paseo, connection: Connection, id: number) {
  const api = ticketApi(connection);
  const ticket = await api.ticket(id);
  const [people, sessions] = await Promise.all([api.members(ticket.project.id), sessionsFor(paseo, connection, ticket)]);
  return { people, work: await workOf(sessions, ticket), canWrite: sessions.length > 0, draft: draftOf(labelOf(connection.url, id)) };
}

/** Asks the ticket's newest session for a handover note, and returns while it writes. */
export async function askForNote(paseo: Paseo, connection: Connection, id: number): Promise<void> {
  const [session] = await sessionsFor(paseo, connection, await ticketApi(connection).ticket(id));
  if (!session) return fail("no_session");
  await ask(paseo, session, labelOf(connection.url, id), ASK);
}

/** Gives a ticket to someone. The branch goes to origin first: once the colleague hears of it, it has to be there. */
export async function assign(input: RpcInput<typeof assignTicket>, paseo: Paseo, connection: Connection): Promise<void> {
  const api = ticketApi(connection);
  if (input.push) {
    const ticket = await api.ticket(input.id);
    const work = await workOf(await sessionsFor(paseo, connection, ticket), ticket);
    // What the user agreed to push is what is there now, or they have to look again.
    if (!work || work.branch !== input.push.branch || work.head !== input.push.head || work.uncommitted > 0) return fail("work_changed");
    await pushBranch(work.path, work.branch, work.head);
  }
  await api.assign(input.id, input.userId, input.note, input.push?.branch ?? null);
  forget(labelOf(connection.url, input.id));
}
