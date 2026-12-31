import type { RpcInput } from "@getpaseo/plugin";
import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { type Me, type Preferences, TEXT_LABEL, TICKET_LABEL, type Ticket, lastRead, type startTicket } from "../shared/contracts";
import { type TicketApi, ticketApi } from "./api";
import { type Connection, fail } from "./connection";
import { localFiles } from "./files";
import { type Base, findBase, findHandover, freeBranch, headOf } from "./git";
import { expectSession } from "./owned";
import { localPath } from "./projects";
import { firstMessage } from "./prompt";
import { type Paseo, labelOf, launchConfig, textMark } from "./sessions";

type Started = { agentId: string };
type Input = RpcInput<typeof startTicket>;

/** Tickets being started right now: the desktop and the phone reach the same daemon. */
const starting = new Set<string>();
/** Starts by the id the app gave them, so that one sent again after a lost answer makes no second session. */
const done = new Map<string, Started>();
const REMEMBERED = 100;
/** Worktrees whose agent then failed to start, for a next try that would make the very same one. */
const unused = new Map<string, string>();

const mine = (ticket: Ticket, me: Me) => ticket.assignee?.id === me.id;

/**
 * Takes the ticket on the server, then starts an agent for it in the project's folder on this host. One
 * still to be sorted out is marked ready before: the user has read it, and says so by starting.
 * All that can be checked is checked before; taking comes before starting, so that of two people only
 * one starts. When the agent still fails to start, the ticket stays with the user, who can try again.
 */
export async function start(input: Input, connection: Connection, paseo: Paseo, preferences: Preferences): Promise<Started> {
  const earlier = done.get(input.requestId);
  if (earlier) return earlier;
  const key = labelOf(connection.url, input.id);
  if (starting.has(key)) fail("already_starting");
  starting.add(key);
  try {
    const started = await run(input, key, connection, paseo, preferences);
    done.set(input.requestId, started);
    if (done.size > REMEMBERED) done.delete(done.keys().next().value ?? "");
    return started;
  } finally {
    starting.delete(key);
  }
}

/** Refuses when the ticket went on after what the user read. The server checks it again as it moves the ticket, unless it is an older one. */
export function checkRead(ticket: Ticket, read: number): void {
  if (lastRead(ticket) !== read) fail("changed_since");
}

/** Takes a ready ticket for the user, without an agent. Any other they may see on a page that is out of date: the same step would send a colleague's work back. */
export async function take(api: Pick<TicketApi, "ticket" | "me" | "move">, id: number): Promise<void> {
  const [found, me] = await Promise.all([api.ticket(id), api.me()]);
  if (found.status !== "ready" || (found.assignee && !mine(found, me))) fail("not_startable");
  await api.move(id, "working", "", false, [], { seen: lastRead(found) });
}

/** Closes an accepted ticket, unless it went on after the list the user chose it from: it may have been sent back and done anew. */
export async function release(api: Pick<TicketApi, "ticket" | "move">, id: number, updatedAt: string, outcome?: string): Promise<void> {
  const found = await api.ticket(id);
  if (found.status !== "accepted" || found.updated_at !== updatedAt) fail("changed_since");
  await api.move(id, "done", "", false, [], { seen: lastRead(found), outcome });
}

async function run(input: Input, key: string, connection: Connection, paseo: Paseo, preferences: Preferences): Promise<Started> {
  const api = ticketApi(connection);
  const [found, me, { projects }, config] = await Promise.all([api.ticket(input.id), api.me(), paseo.projects.list(), launchConfig(paseo, input.choiceId)]);
  const resumed = found.status === "working" && mine(found, me);
  // Someone else's ticket is theirs to start, for an admin too: the server would leave it with them.
  if (!resumed && !((found.status === "ready" || found.status === "triage") && (!found.assignee || mine(found, me)))) fail("not_startable");

  const cwd = localPath(connection.url, found.project, preferences.projectPaths, projects);
  if (!cwd || !(await stat(cwd).then((item) => item.isDirectory(), () => false))) return fail("no_local_project");
  const carriedOn = input.worktree && input.continueWork ? found.branch : null;
  const base = !input.worktree ? null : carriedOn ? await findHandover(cwd, carriedOn) : await findBase(cwd, found.project.default_branch);

  // Only what the user had before them when they said so: what came since is no one's reading yet.
  if (found.status === "triage") {
    if (input.read === null) return fail("unread");
    checkRead(found, input.read);
    await api.move(input.id, "ready", "", false, [], { seen: input.read });
  }
  const ticket = resumed ? found : await api.move(input.id, "working");
  // It may have been given to someone else since it was read.
  if (ticket.status !== "working" || !mine(ticket, me)) fail("not_startable");
  const expected = expectSession({ [TICKET_LABEL]: key, [TEXT_LABEL]: textMark(ticket) });
  const options = {
    title: `#${ticket.id} ${ticket.title}`,
    prompt: firstMessage(ticket, { prefix: preferences.promptPrefix, instructions: input.instructions, worktree: input.worktree, carriedOn, paths: await localFiles(api, ticket) }),
    config,
    labels: expected.labels,
    // A create that the client sends again after a reconnect does not make a second agent.
    idempotencyKey: `paseo-issues-${randomUUID()}`,
  };
  const failed = (error: unknown): never => {
    expected.forget();
    throw error;
  };
  if (!base) return { agentId: (await paseo.agents.create({ ...options, cwd }).catch(failed)).id };

  const place = `${key} ${cwd} ${base.commit}`;
  const workspace = (await leftOver(paseo, place, base)) ?? (await newWorktree(paseo, cwd, base, ticket, options.title).catch(failed));
  unused.set(place, workspace.id);
  const agent = await workspace.agents.create(options).catch(failed);
  unused.delete(place);
  return { agentId: agent.id };
}

async function leftOver(paseo: Paseo, place: string, base: Base) {
  const id = unused.get(place);
  if (!id) return null;
  const workspace = paseo.workspaces.ref(id);
  const there = await workspace.refresh().catch(() => null);
  // Used by someone in the meantime, it is not the fresh start it was.
  return there && workspace.directory && (await headOf(workspace.directory)) === base.commit ? workspace : null;
}

async function newWorktree(paseo: Paseo, cwd: string, base: Base, ticket: Ticket, title: string) {
  const branchName = await freeBranch(cwd, ticket.id);
  return paseo.workspaces.create({
    title,
    source: { kind: "worktree", cwd, action: "branch-off", branchName, baseBranch: base.ref, worktreeSlug: branchName.replace("/", "-") },
  });
}
