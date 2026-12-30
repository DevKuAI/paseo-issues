import { LINKED_LABEL, TEXT_LABEL, TICKET_LABEL } from "../shared/contracts";
import { ticketApi } from "./api";
import { type Connection, fail } from "./connection";
import { ownLabels, remember } from "./owned";
import { type Paseo, SUBMITTED, labelOf, textMark, ticketOf } from "./sessions";

/** What a session has once it is no longer a ticket's: labels are merged, never removed. */
const NONE = { [TICKET_LABEL]: "", [TEXT_LABEL]: "", [LINKED_LABEL]: "" };

/** One after the other for each session: of two tickets chosen at once, the second would be taken for nothing. */
const running = new Map<string, Promise<unknown>>();
function inTurn(agentId: string, run: () => Promise<void>): Promise<void> {
  const turn = (running.get(agentId) ?? Promise.resolve()).catch(() => undefined).then(run);
  running.set(agentId, turn);
  return turn.finally(() => running.get(agentId) === turn && running.delete(agentId));
}

/**
 * Makes a session that is there already the ticket's, as if it had been started for it. A ticket that waits
 * is taken first, as by starting on it. Only the user asks for this, in the app: agents have no tool for it.
 */
export const link = (paseo: Paseo, connection: Connection, id: number, agentId: string): Promise<void> =>
  inTurn(agentId, async () => {
    const agent = paseo.agents.ref(agentId);
    // Known before the ticket is taken.
    if (typeof agent.update !== "function") return fail("old_paseo");
    if (!(await agent.refresh().catch(() => null))) return fail("no_session");
    if (ticketOf((await ownLabels(agentId)) ?? undefined, connection.url) !== null) return fail("already_linked");
    const api = ticketApi(connection);
    const [found, me] = await Promise.all([api.ticket(id), api.me()]);
    const free = !found.assignee && found.status === "ready";
    if (!free && found.assignee?.id !== me.id) return fail("not_startable");
    const ticket = found.status === "ready" ? await api.move(id, "working") : found;
    // It may have been given to someone else since it was read.
    if (ticket.assignee?.id !== me.id) return fail("not_startable");
    const labels = { [TICKET_LABEL]: labelOf(connection.url, id), [TEXT_LABEL]: textMark(ticket), [LINKED_LABEL]: "1" };
    await agent.update({ labels });
    await remember(agentId, labels);
    await reopen(agent);
  });

/** Undoes `link`. A session that was started for its ticket stays with it. The ticket stays as it is. */
export const unlink = (paseo: Paseo, agentId: string): Promise<void> =>
  inTurn(agentId, async () => {
    if (!(await ownLabels(agentId))?.[LINKED_LABEL]) return;
    const agent = paseo.agents.ref(agentId);
    await agent.refresh();
    // First what can fail, so that it can be tried again.
    await agent.update({ labels: NONE });
    await remember(agentId, NONE);
    // What it submitted was of this ticket, and says nothing of the next.
    await agent.setMetadata({ [SUBMITTED]: null }).catch(() => undefined);
    await reopen(agent);
  });

/** Gives the session the tools of its ticket, or takes them away. One in the middle of a turn has that when it opens next; its tools ask whose it is. */
async function reopen(agent: ReturnType<Paseo["agents"]["ref"]>): Promise<void> {
  if (agent.status === "idle") await agent.reload().catch(() => undefined);
}
