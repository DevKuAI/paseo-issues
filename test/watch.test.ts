import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Refusal } from "../server/api";
import { type News, type Seen, look, lookForNew, readSeen } from "../server/watch";
import type { Ticket, TicketEvent } from "../shared/contracts";
import { ticket } from "./fixtures";

const me = { id: 7, name: "Ann", role: "member" };
const ben = { id: 8, name: "Ben" };
const at = (minute: number) => new Date(Date.UTC(2026, 11, 29, 0, minute)).toISOString();
const step = (minute: number, by: { id: number; name: string }, kind = "assigned", body: string | null = null): TicketEvent =>
  ({ id: minute, kind, user: by, old: null, new: null, body, files: [], public: false, created_at: at(minute) });
const mine = (id: number, ...events: TicketEvent[]): Ticket => ticket({ id, assignee: me, events, updated_at: events.at(-1)?.created_at });

/** One look at these tickets; says which news went out, as "id:event". */
async function see(tickets: Ticket[], before: Seen | null, options: { account?: string; answer?: (news: News) => boolean; detail?: Ticket; unreadable?: number; reason?: Error; truncated?: boolean; current?: boolean } = {}) {
  const told: string[] = [];
  const api = { tickets: async () => ({ tickets, truncated: options.truncated ?? false }), ticket: async (id: number) => {
    if (id === options.unreadable) throw options.reason ?? new Error("unreachable");
    const found = options.detail ?? tickets.find((item) => item.id === id);
    if (!found) throw new Refusal("not found", 404);
    return found;
  } };
  const tell = async (news: News) => {
    if (options.answer && !options.answer(news)) return false;
    told.push(`${news.ticket.id}:${news.event.id}`);
    return true;
  };
  return { told, now: await look(api, options.account ?? "a", me, before, tell, async () => options.current ?? true) };
}

test("the first look at an account only takes note", async () => {
  const { told, now } = await see([mine(1, step(1, ben))], null);
  expect(told).toEqual([]);
  expect((await see([mine(1, step(1, ben))], now)).told).toEqual([]);
  expect((await see([mine(1, step(1, ben))], now, { account: "b" })).told).toEqual([]);
});

test("what others gave or moved is told once, the user's own steps never", async () => {
  const { now } = await see([], null);
  const tickets = [mine(1, step(1, ben)), mine(2, step(1, ben), step(2, me, "status")), mine(3, step(1, ben, "assigned", "mind the styles"), step(2, ben, "status"))];
  const first = await see(tickets, now);
  expect(first.told).toEqual(["1:1", "3:1"]);
  expect((await see(tickets, first.now)).told).toEqual([]);
  // Sent back by a reviewer, then only commented on.
  const back = await see([mine(1, step(1, ben), step(5, ben, "status"))], first.now);
  expect(back.told).toEqual(["1:5"]);
  expect((await see([mine(1, step(1, ben), step(5, ben, "status"), step(6, ben, "comment", "hi"))], back.now)).told).toEqual([]);
});

test("passed on and given back between two looks, it is news", async () => {
  const { now } = await see([mine(1, step(1, ben))], null);
  expect((await see([mine(1, step(1, ben), step(2, me), step(3, ben))], now)).told).toEqual(["1:3"]);
});

test("a ticket that has gone to someone else meanwhile is not told", async () => {
  const { now } = await see([], null);
  expect((await see([mine(1, step(1, ben))], now, { detail: { ...mine(1, step(1, ben)), assignee: ben } })).told).toEqual([]);
});

/** A step that passes a ticket from one to another. */
const pass = (minute: number, by: typeof ben, from: typeof ben, to: typeof ben): TicketEvent => ({ ...step(minute, by), old: from.name, new: to.name });
const cy = { id: 9, name: "Cy" };

test("a ticket that others took away or ended is told once, what the user did is not", async () => {
  const { now } = await see([mine(1, step(1, ben)), mine(2, step(1, ben))], null);
  const rest = [mine(2, step(1, ben))];
  const taken = { ...mine(1, step(1, ben), pass(4, ben, me, ben), step(5, ben, "status"), pass(6, cy, ben, cy)), assignee: cy };
  const after = await see(rest, now, { detail: taken });
  expect(after.told).toEqual(["1:4"]); // that it went, not what others made of it
  expect((await see(rest, after.now, { detail: taken })).told).toEqual([]);
  // The user gave it to Ben, who gave it on.
  expect((await see(rest, now, { detail: { ...mine(1, step(1, ben), pass(4, me, me, ben), pass(5, ben, ben, cy)), assignee: cy } })).told).toEqual([]);

  expect((await see([], after.now, { detail: { ...mine(2, step(1, ben), step(6, ben, "status")), status: "done" } })).told).toEqual(["2:6"]);
});

test("a missing ticket is kept until it is known what became of it", async () => {
  const { now } = await see([mine(1, step(1, ben))], null);
  const taken = { ...mine(1, step(1, ben), pass(4, ben, me, ben)), assignee: ben };
  for (const reason of [new Error("unreachable"), new Refusal("busy", 503), new Refusal("slow down", 429)]) {
    const away = await see([], now, { unreadable: 1, reason });
    expect((await see([], away.now, { detail: taken })).told).toEqual(["1:4"]);
  }
  const limited = await see([], now, { detail: taken, answer: () => false });
  expect((await see([], limited.now, { detail: taken })).told).toEqual(["1:4"]);
  const cut = await see([], now, { truncated: true });
  expect((await see([], cut.now, { detail: taken })).told).toEqual(["1:4"]);
  expect((await see([], now, { unreadable: 1, reason: new Refusal("not found", 404) })).now.tickets).toEqual({});
});

test("a ticket that came back while the list was read is told once", async () => {
  const { now } = await see([mine(1, step(1, ben))], null);
  const back = mine(1, step(1, ben), pass(2, ben, me, ben), pass(3, ben, ben, me));
  const first = await see([], now, { detail: back });
  expect(first.told).toEqual(["1:3"]);
  expect((await see([back], first.now)).told).toEqual([]);
});

test("what could not be told is tried again, and only that", async () => {
  const { now } = await see([], null);
  const tickets = [mine(1, step(1, ben)), mine(2, step(2, ben))];
  const limited = await see(tickets, now, { answer: ({ ticket }) => ticket.id === 1 });
  expect(limited.told).toEqual(["1:1"]);
  expect((await see(tickets, limited.now)).told).toEqual(["2:2"]);
});

test("after a change of account or a stop nothing more goes out", async () => {
  const { now } = await see([], null);
  const stopped = await see([mine(1, step(1, ben))], now, { current: false });
  expect(stopped.told).toEqual([]);
  expect(stopped.now).toEqual(now);
});

test("one ticket that cannot be read does not hold up or repeat the others", async () => {
  const { now } = await see([], null);
  const tickets = [mine(1, step(1, ben)), mine(2, step(2, ben)), mine(3, step(3, ben))];
  const partly = await see(tickets, now, { unreadable: 2 });
  expect(partly.told).toEqual(["1:1", "3:3"]);
  expect((await see(tickets, partly.now)).told).toEqual(["2:2"]);
});

test("a change between the list and the reading is told once", async () => {
  const { now } = await see([mine(1, step(1, ben))], null);
  const later = mine(1, step(1, ben), step(2, ben), step(3, ben, "status"));
  const first = await see([mine(1, step(1, ben), step(2, ben))], now, { detail: later });
  expect(first.told).toEqual(["1:3"]);
  expect((await see([later], first.now)).told).toEqual([]);
});

test("a file that cannot be read makes the next look the first", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "paseo-issues-seen-")), "seen.json");
  expect(await readSeen(file)).toBeNull();
  for (const text of ["{", '{"account":"a","tickets":[14]}']) {
    writeFileSync(file, text);
    expect(await readSeen(file)).toBeNull();
  }
  writeFileSync(file, '{"account":"a","tickets":{"14":"2026-12-29T00:00:00Z"}}');
  expect(await readSeen(file)).toMatchObject({ account: "a" });
});

/** One look for tickets to be sorted out; says which were told, as "id:event". */
async function sort(tickets: Ticket[], before: number[] | undefined, options: { detail?: Ticket; unreadable?: number; answer?: boolean; truncated?: boolean; current?: boolean; status?: "triage" | "ready"; people?: readonly { id: number; name: string }[] } = {}) {
  const told: string[] = [];
  const api = { members: async () => [...(options.people ?? [me, ben])], tickets: async () => ({ tickets, truncated: options.truncated ?? false }), ticket: async (id: number) => {
    if (id === options.unreadable) throw new Error("unreachable");
    return options.detail ?? tickets.find((item) => item.id === id)!;
  } };
  const tell = async ({ ticket: { id }, event }: News) => Boolean(options.answer ?? true) && Boolean(told.push(`${id}:${event.id}`));
  return { told, now: await lookForNew(api, options.status ?? "triage", before, tell, async () => options.current ?? true) };
}
const fresh = (id: number, ...events: TicketEvent[]): Ticket => ticket({ id, status: "triage", assignee: null, events: events.length ? events : [step(1, ben, "created")] });

test("a new ticket to be sorted out is told once, those of the first look and the user's own are not", async () => {
  const first = await sort([fresh(1)], undefined);
  expect(first).toEqual({ told: [], now: [1] });
  const second = await sort([fresh(2, step(3, ben, "created"), step(4, ben, "comment", "hi")), fresh(1), { ...fresh(3), assignee: me }], first.now);
  expect(second).toEqual({ told: ["2:3"], now: [2, 1] });
  expect((await sort([fresh(2), fresh(1)], second.now)).told).toEqual([]);
});

test("one that comes back to be sorted out is told again", async () => {
  const gone = await sort([], [1]);
  expect(gone.now).toEqual([]);
  expect((await sort([fresh(1, step(1, ben, "created"), step(5, ben, "status"))], gone.now)).told).toEqual(["1:5"]);
});

test("a new ticket that could not be told is tried again, one sorted out meanwhile is let go", async () => {
  expect(await sort([fresh(1), fresh(2)], [], { unreadable: 1 })).toEqual({ told: ["2:1"], now: [2] });
  expect((await sort([fresh(1)], [], { answer: false })).now).toEqual([]);
  expect(await sort([fresh(1)], [], { detail: { ...fresh(1), status: "ready" } })).toEqual({ told: [], now: [1] });
  expect(await sort([fresh(1)], [9], { current: false })).toEqual({ told: [], now: [9] });
  expect((await sort([fresh(1)], [9], { truncated: true })).now).toEqual([1, 9]);
});

test("what someone has already is theirs to hear of", async () => {
  expect(await sort([{ ...fresh(1), assignee: ben }], [])).toEqual({ told: [], now: [] });
});

test("what waited with someone is told to the others once it waits for anyone, and only once", async () => {
  const theirs = { ...fresh(1), assignee: ben };
  for (const [after, people] of [[fresh(1), [me, ben]], [theirs, [me]]] as const) {
    const first = await sort([theirs], undefined);
    const second = await sort([after], first.now, { people });
    expect(second).toEqual({ told: ["1:1"], now: [1] });
    expect((await sort([after], second.now, { people })).told).toEqual([]);
  }
  // A project that is switched off lists nobody, which changes nothing.
  expect(await sort([theirs], [], { people: [] })).toEqual({ told: [], now: [] });
  expect(await sort([theirs], [1], { people: [] })).toEqual({ told: [], now: [1] });
  // Among more than were listed as well.
  expect((await sort([theirs], [1, 9], { truncated: true })).now).toEqual([9]);
});

test("what the system adds is told to whoever has the ticket, what a colleague writes is not", async () => {
  const { now } = await see([], null);
  const shop = { id: 3, name: "Store" };
  const sent = (...events: TicketEvent[]) => ({ ...mine(1, ...events), from_service: true, creator: shop });
  const first = await see([sent(step(1, shop, "comment", "one more thing"))], now);
  expect(first.told).toEqual(["1:1"]);
  expect((await see([sent(step(1, shop, "comment"), step(2, ben, "comment", "hi"))], first.now)).told).toEqual([]);
});

test("a ticket that a system sent ready is told, not one that a colleague made or marked ready", async () => {
  const ready = (id: number, change: Partial<Ticket> = {}) => ({ ...fresh(id), status: "ready", ...change });
  const marked = ready(3, { events: [step(1, ben, "created"), step(2, ben, "status")] });
  expect(await sort([ready(1), ready(2, { from_service: false }), marked, ready(4, { assignee: ben })], [], { status: "ready" })).toEqual({ told: ["1:1"], now: [1, 2, 3, 4] });
  expect((await sort([ready(1)], undefined, { status: "ready" })).told).toEqual([]);
});
