import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type News, type Seen, look, readSeen } from "../server/watch";
import type { Ticket, TicketEvent } from "../shared/contracts";
import { ticket } from "./fixtures";

const me = { id: 7, name: "Ann", role: "member" };
const ben = { id: 8, name: "Ben" };
const at = (minute: number) => new Date(Date.UTC(2026, 11, 29, 0, minute)).toISOString();
const step = (minute: number, by: { id: number; name: string }, kind = "assigned", body: string | null = null): TicketEvent =>
  ({ id: minute, kind, user: by, old: null, new: null, body, public: false, created_at: at(minute) });
const mine = (id: number, ...events: TicketEvent[]): Ticket => ticket({ id, assignee: me, events, updated_at: events.at(-1)?.created_at });

/** One look at these tickets; says which news went out, as "id:event". */
async function see(tickets: Ticket[], before: Seen | null, options: { account?: string; answer?: (news: News) => boolean; detail?: Ticket; unreadable?: number; current?: boolean } = {}) {
  const told: string[] = [];
  const api = { tickets: async () => ({ tickets, truncated: false }), ticket: async (id: number) => {
    if (id === options.unreadable) throw new Error("unreachable");
    return options.detail ?? (tickets.find((item) => item.id === id) as Ticket);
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
