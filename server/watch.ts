import type { PluginServerContext } from "@getpaseo/plugin/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { type Me, OPEN, type Ticket, type TicketEvent } from "../shared/contracts";
import { Refusal, type TicketApi, ticketApi } from "./api";
import { changed } from "./changes";
import { type Connection, DATA_DIR, readConnection } from "./connection";

const EVERY_MS = 60_000;
const FILE = join(DATA_DIR, "seen.json");

/** When each ticket of the user had last changed, as of the last look. */
const seen = z.object({ account: z.string(), tickets: z.record(z.string(), z.string()) });
export type Seen = z.infer<typeof seen>;
export type News = { ticket: Ticket; event: TicketEvent };

/**
 * What someone else did last to a ticket that is the user's, or was at the time given: gave it to them,
 * moved it, or took it away. A note among it is worth more than the bare last step.
 */
export function newsOf(ticket: Ticket, me: Me, since: string | undefined): TicketEvent | null {
  const steps = (ticket.events ?? []).filter(({ kind, created_at }) => (kind === "assigned" || kind === "status") && (!since || Date.parse(created_at) > Date.parse(since)));
  if (ticket.assignee?.id !== me.id) {
    // What becomes of it in other hands is not the user's business any more, only that it went.
    const taken = since ? steps.findLast(({ kind, old }) => kind === "assigned" && old === me.name) : undefined;
    return taken && taken.user?.id !== me.id ? taken : null;
  }
  const last = steps.at(-1);
  if (!last || last.user?.id === me.id) return null;
  return steps.findLast(({ body, user }) => body && user?.id === last.user?.id) ?? last;
}

/**
 * Looks once at the user's tickets and tells of what is new. The first look at an account only takes
 * note: what waited before is no news. A ticket counts as seen once its news is out, so what could
 * not be told is tried again at the next look. `current` says whether to go on.
 */
export async function look(api: Pick<TicketApi, "tickets" | "ticket">, account: string, me: Me, before: Seen | null, tell: (news: News) => Promise<boolean>, current: () => Promise<boolean>): Promise<Seen> {
  const { tickets, truncated } = await api.tickets({ status: OPEN, assignee: "me" });
  const known = before?.account === account ? before.tickets : null;
  const now: Seen = { account, tickets: {} };
  for (const { id, updated_at } of tickets) {
    const since = known?.[id];
    if (!known || since === updated_at) {
      now.tickets[id] = updated_at;
      continue;
    }
    // Read again: it may have gone to someone else, or changed once more, since the list was made.
    const ticket = await api.ticket(id).catch(() => null);
    if (!(await current())) return before ?? now;
    const event = ticket && newsOf(ticket, me, since);
    const done = ticket && (!event || (await tell({ ticket, event }).catch(() => false)));
    if (done) now.tickets[id] = ticket.updated_at;
    else if (since) now.tickets[id] = since;
  }
  // Those of the last look that are missing now: taken away, or ended.
  const listed = new Set(tickets.map(({ id }) => String(id)));
  for (const [id, since] of Object.entries(known ?? {}).filter(([id]) => !listed.has(id))) {
    // Kept for the next look, unless all there is to tell of it was told or the user may not see it any more.
    now.tickets[id] = since;
    // With more tickets than were listed, it may just not have come up.
    if (truncated) continue;
    const ticket = await api.ticket(Number(id)).catch((error: unknown) => (error instanceof Refusal && error.status === 404 ? "hidden" : null));
    if (!(await current())) return before ?? now;
    if (ticket === null) continue;
    const event = ticket === "hidden" ? null : newsOf(ticket, me, since);
    if (ticket !== "hidden" && event && !(await tell({ ticket, event }).catch(() => false))) continue;
    // It may have come back since the list was made.
    if (ticket !== "hidden" && ticket.assignee?.id === me.id && OPEN.some((status) => status === ticket.status)) now.tickets[id] = ticket.updated_at;
    else delete now.tickets[id];
  }
  return now;
}

/** What the last look saw; null when there was none, or its file cannot be read, which makes the next look the first. */
export const readSeen = (file: string): Promise<Seen | null> =>
  readFile(file, "utf8")
    .then((text) => seen.parse(JSON.parse(text)))
    .catch(() => null);

/** Tells the user what others did with their tickets, looking now and then, and when `look` is called. */
export function watch(server: Pick<PluginServerContext, "notifications">): { look(): void; stop(): void } {
  let stopped = false;
  let busy = false;
  let again = false;

  const once = async (connection: Connection) => {
    const api = ticketApi(connection);
    const me = await api.me();
    const before = await readSeen(FILE);
    // Another account or a stopped plugin: what is still under way is not for this user any more.
    const current = async () => !stopped && (await readConnection()) === connection;
    const tell = async ({ ticket, event }: News) => {
      const { status } = await server.notifications.send({
        title: `#${ticket.id} ${ticket.title}`,
        // Names and the colleague's own words: the daemon does not know the language of the app.
        body: [ticket.project.name, event.user?.name, event.body].filter(Boolean).join(" · "),
        key: `ticket-${ticket.id}-${event.id}`,
        open: { type: "screen", screenId: "tickets", params: { server: connection.url, id: String(ticket.id) } },
      });
      return status !== "rate_limited";
    };
    const now = await look(api, `${connection.url}#${me.id}`, me, before, tell, current);
    if (!(await current())) return;
    if (JSON.stringify(now.tickets) !== JSON.stringify(before?.tickets)) changed();
    await mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
    await writeFile(FILE, JSON.stringify(now), { mode: 0o600 });
  };

  const tick = async () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        const connection = await readConnection();
        // The server may be away or refuse the token; the plugin's screens say so, and the next look tries again.
        if (connection && !stopped) await once(connection).catch(() => undefined);
      } while (again && !stopped);
    } finally {
      busy = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), EVERY_MS);
  return {
    look: () => void tick(),
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
