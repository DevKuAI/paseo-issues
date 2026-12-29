import type { RpcInput } from "@getpaseo/plugin";
import type { Draft, Work, assignTicket } from "../shared/contracts";
import { ticketApi } from "./api";
import { type Connection, fail } from "./connection";
import { isTicketBranch, pushBranch, stateOf } from "./git";
import { type Paseo, labelOf, sessionsOf } from "./sessions";

const ASK = [
  "This ticket goes to a colleague, who will carry on without having seen this session. Write the handover note.",
  "Cover what is done, what is left, decisions and their reasons, and what was checked with which result. Be brief and exact, and say what you are not sure of.",
  "Do not change any files and do not use the ticket_ tools. Answer with the note alone, in the language of the ticket.",
].join("\n");

/** Notes that agents were asked to write, by ticket. They live as long as the plugin does. */
const drafts = new Map<string, Draft>();

/** The work on a ticket that is on this host: where its newest session stands. null when there is none in Git. */
async function workOf(paseo: Paseo, connection: Connection, id: number, defaultBranch: string): Promise<Work | null> {
  const [newest] = await sessionsOf(paseo, connection.url, id);
  const state = newest ? await stateOf(newest.cwd) : null;
  // Only a branch made for this ticket is offered: another one, or the project's own, is not ours to push.
  return state && isTicketBranch(state.branch, id) && state.branch !== defaultBranch ? state : null;
}

export async function prepare(paseo: Paseo, connection: Connection, id: number) {
  const { project } = await ticketApi(connection).ticket(id);
  const [people, work, [newest]] = await Promise.all([ticketApi(connection).members(project.id), workOf(paseo, connection, id, project.default_branch), sessionsOf(paseo, connection.url, id)]);
  return { people, work, canWrite: Boolean(newest), draft: drafts.get(labelOf(connection.url, id)) ?? null };
}

/** Asks the ticket's newest session for a handover note, and returns while it writes. */
export async function askForNote(paseo: Paseo, connection: Connection, id: number): Promise<void> {
  const key = labelOf(connection.url, id);
  if (drafts.get(key)?.state === "writing") return;
  const [newest] = await sessionsOf(paseo, connection.url, id);
  if (!newest) return fail("no_session");
  if (newest.status !== "idle") return fail("agent_busy");
  drafts.set(key, { state: "writing", text: "" });
  void paseo.agents
    .ref(newest.agentId)
    .run(ASK)
    .then(
      ({ status, lastMessage }) => (status === "idle" && lastMessage ? { state: "written" as const, text: lastMessage } : { state: "failed" as const, text: "" }),
      () => ({ state: "failed" as const, text: "" }),
    )
    .then((draft) => drafts.set(key, draft));
}

/** Gives a ticket to someone. The branch goes to origin first: once the colleague hears of it, it has to be there. */
export async function assign(input: RpcInput<typeof assignTicket>, paseo: Paseo, connection: Connection): Promise<void> {
  const api = ticketApi(connection);
  if (input.push) {
    const { project } = await api.ticket(input.id);
    const work = await workOf(paseo, connection, input.id, project.default_branch);
    // What the user agreed to push is what is there now, or they have to look again.
    if (!work || work.branch !== input.push || work.uncommitted > 0) return fail("work_changed");
    await pushBranch(work.path, work.branch);
  }
  await api.assign(input.id, input.userId, input.note, input.push);
  drafts.delete(labelOf(connection.url, input.id));
}
