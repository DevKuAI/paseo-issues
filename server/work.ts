import { type Agreed, LINKED_LABEL, type Push, type Result, type Ticket } from "../shared/contracts";
import { ticketApi } from "./api";
import { type Connection, fail } from "./connection";
import { changes, checkoutOf, compare, isSpare, isTicketBranch, mergeInto, pushBranch, sameRepository, stateOf } from "./git";
import { returned } from "./prompt";
import { type Paseo, outdated, sessionsOf } from "./sessions";

/** Checks that a project runs before each push may take minutes. */
const PUSH_BASE_MS = 15 * 60_000;

/** Pushes of a project's branch that run or failed, by folder. */
const pushes = new Map<string, Push>();

/** The session's branch, when it is this ticket's own and a branch of the project's folder, against the project's. */
async function find(paseo: Paseo, connection: Connection, ticket: Ticket, folder: string | null) {
  if (!folder) return null;
  const sessions = await sessionsOf(paseo, connection.url, ticket.id);
  // One that was only linked may work on anything else besides: its branch says nothing of the ticket.
  const newest = sessions.find(({ labels }) => !labels[LINKED_LABEL]) ?? sessions[0];
  const state = newest ? await stateOf(newest.cwd) : null;
  const base = ticket.project.default_branch;
  if (!newest || !state || !isTicketBranch(state.branch, ticket.id) || state.branch === base) return null;
  if (!(await sameRepository(folder, state.path))) return null;
  const difference = await compare(folder, base, state.branch);
  if (!difference) return null;
  const [uncommitted, worktree] = await Promise.all([changes(state.path), isSpare(state.path, folder)]);
  const result: Result = { branch: state.branch, base, uncommitted, worktree, ...difference, push: pushes.get(folder) ?? null };
  return { result, folder, path: state.path, workspaceId: newest.workspaceId };
}

/** What came out of a ticket, as this host has it. null when nothing of it is here. */
export const resultOf = async (paseo: Paseo, connection: Connection, ticket: Ticket, folder: string | null): Promise<Result | null> =>
  (await find(paseo, connection, ticket, folder))?.result ?? null;

/** The work as the user saw it, or they have to look again. */
async function seen(paseo: Paseo, connection: Connection, ticket: Ticket, folder: string | null, agreed: Agreed) {
  const work = await find(paseo, connection, ticket, folder);
  const same = work && work.result.branch === agreed.branch && work.result.head === agreed.head && work.result.base === agreed.base;
  return same ? work : fail("work_changed");
}

/** Merges a ticket's work into the project's branch in the project's folder. Nothing leaves this host. */
export async function merge(paseo: Paseo, connection: Connection, ticket: Ticket, folder: string | null, agreed: Agreed): Promise<void> {
  // Asked before anything changes here: the server would refuse to accept it only afterwards. What was accepted
  // elsewhere, by a colleague or in the panel, is still to be merged here.
  if (ticket.status !== "review" && ticket.status !== "accepted") return fail("not_in_review");
  const work = await seen(paseo, connection, ticket, folder, agreed);
  if (!work.result.merged) await mergeInto(work.folder, agreed.base, agreed.head, agreed.branch);
}

/** Pushes the project's branch, and returns while it does. */
export async function pushBase(paseo: Paseo, connection: Connection, ticket: Ticket, folder: string | null, agreed: Agreed & { baseHead: string }): Promise<void> {
  const { base, baseHead } = agreed;
  const work = await seen(paseo, connection, ticket, folder, agreed);
  if (work.result.baseHead !== baseHead) return fail("work_changed");
  if (pushes.get(work.folder)?.state === "running") return fail("push_running");
  pushes.set(work.folder, { state: "running", text: "" });
  void pushBranch(work.folder, base, baseHead, PUSH_BASE_MS).then(
    () => pushes.delete(work.folder),
    (error: Error) => pushes.set(work.folder, { state: "failed", text: error.message }),
  );
}

/** Archives the worktree of a ticket whose work is all in the project's branch. Paseo's own warnings stop it. */
export async function archive(paseo: Paseo, connection: Connection, ticket: Ticket, folder: string | null, agreed: Agreed): Promise<void> {
  const { result, path, workspaceId } = await seen(paseo, connection, ticket, folder, agreed);
  // What becomes of the push is told beside the work, which goes with the worktree.
  if (result.push?.state === "running") return fail("push_running");
  if (!result.worktree || !result.merged || result.uncommitted.length) return fail("work_changed");
  const workspace = paseo.workspaces.ref(workspaceId ?? fail("no_session"));
  await workspace.refresh();
  // What goes is the workspace's folder: it has to be the one that was looked at.
  if (!workspace.directory || (await checkoutOf(workspace.directory)) !== (await checkoutOf(path))) return fail("work_changed");
  const { archivedAt, warnings, error } = await workspace.archive();
  if (!archivedAt) throw new Error(warnings?.map(({ message }) => message).join("\n") || error || "archive");
}

/** Passes on to the ticket's session why its work came back. */
export async function carryOn(paseo: Paseo, connection: Connection, id: number): Promise<{ agentId: string }> {
  const api = ticketApi(connection);
  const [ticket, me, [newest]] = await Promise.all([api.ticket(id), api.me(), sessionsOf(paseo, connection.url, id)]);
  if (ticket.status !== "working" || ticket.assignee?.id !== me.id) return fail("not_startable");
  if (!newest) return fail("no_session");
  if (outdated(newest.labels, ticket)) return fail("outdated_session");
  await paseo.agents.ref(newest.agentId).send(returned(ticket), { activeTurnBehavior: "queue" });
  return { agentId: newest.agentId };
}

