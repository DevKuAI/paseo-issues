import { expect, test } from "vitest";
import { actionsFor, canStart, canTake, readFirst } from "../client/actions";
import { type Attached, attachedOf, give, openDraft } from "../client/drafts";
import { forget, keep, peek, take } from "../client/kept";
import { answer } from "../client/messages";
import { byProject, release, textOf, without } from "../client/release";
import { demote, readTime, shortTime, writeTime } from "../client/text";
import { started, ticket } from "./fixtures";
import en from "../client/locales/en.json";
import zhCN from "../client/locales/zh-CN.json";
import { ERROR_CODES, STATUSES, inScope, isWorkOf, unconfirmed } from "../shared/contracts";

const keys = (value: object, path = ""): string[] =>
  Object.entries(value).flatMap(([key, inner]) => (typeof inner === "string" ? [`${path}${key}`] : keys(inner as object, `${path}${key}.`)));

test("both languages have every text, with the same blanks", () => {
  // Chinese has one form for any number.
  expect(keys(zhCN)).toEqual(keys(en).filter((key) => !key.endsWith("_one")));
  const blanks = (text: object) => [...new Set(JSON.stringify(text).match(/\{\{\w+\}\}/g))].sort();
  expect(blanks(zhCN)).toEqual(blanks(en));
  for (const code of ERROR_CODES) expect(en.error).toHaveProperty(code);
  for (const status of STATUSES) expect(en.status).toHaveProperty(status);
});

test("whoever sees a ticket may do all its status allows", () => {
  expect(actionsFor({ status: "review", withdrawn_at: null }).map(({ name }) => name)).toEqual(["approve", "return", "close", "comment"]);
  expect(actionsFor({ status: "invented", withdrawn_at: null }).map(({ name }) => name)).toEqual(["comment"]);
});

test("tickets are the user's, free to take, or someone else's, and only the first two can be started", () => {
  const me = { id: 1 };
  const [mine, theirs] = [{ id: 1, name: "A" }, { id: 2, name: "B" }];
  const scopes = (status: string, scope: "mine" | "free" | "all") => [mine, null, theirs].map((assignee) => inScope({ status, assignee }, scope, me));
  expect(scopes("ready", "mine")).toEqual([true, false, false]);
  expect(scopes("ready", "free")).toEqual([false, true, false]);
  expect(scopes("needs_info", "free")).toEqual([false, false, false]); // waits for the reporter
  expect(scopes("done", "all")).toEqual([true, true, true]);
  const starts = (status: string) => [mine, null, theirs].map((assignee) => canStart({ status, assignee }, me));
  expect(starts("ready")).toEqual([true, true, false]);
  expect(starts("working")).toEqual([true, false, false]);
  expect(starts("triage")).toEqual([false, false, false]);
  expect([mine, null, theirs].map((assignee) => canTake({ status: "triage", assignee }, me))).toEqual([true, true, false]);
  expect(canTake({ status: "needs_info", assignee: mine }, me)).toBe(false);
});

test("the work is of whoever started last, wherever the ticket went since", () => {
  const [me, ben] = [{ id: 1, name: "A" }, { id: 2, name: "B" }];
  const back = { ...started(ben, 3), old: "review" }; // sent back by a reviewer
  const passed = { ...started(ben, 4), kind: "assigned", old: "A", new: "B" };
  expect(isWorkOf({ events: [started(me)] }, me)).toBe(true);
  expect(isWorkOf({ events: [started(me), back, passed] }, me)).toBe(true);
  expect(isWorkOf({ events: [started(me), started(ben, 2)] }, me)).toBe(false);
  expect(isWorkOf({ events: [started(me), started(ben, 2), started(me, 3)] }, me)).toBe(true);
  expect(isWorkOf({ events: [] }, me)).toBe(false);
});

test("a draft is forgotten with all its parts, and no other", () => {
  keep("new:own:title", "A");
  keep("new:own:content", "B");
  keep("new:agent:title", "C");
  forget("new:own:");
  expect([take("new:own:title"), take("new:own:content"), take("new:agent:title"), take("new:agent:title")]).toEqual([undefined, undefined, "C", undefined]);
});

test("a text given with /ticket opens in its own form, and no draft is lost to it", () => {
  const [a, b] = ["https://a.example.com", "https://b.example.com"];
  const [first, second] = [give("First\nmore", "/shop"), give("Second", null)];
  keep(`${openDraft(b, {})}title`, "Begun on B");
  expect(openDraft(a, {})).not.toBe(openDraft(b, {}));

  // Another form takes neither, and the draft on B stays beside what is given there.
  expect(peek(`${openDraft(a, {})}title`)).toBeUndefined();
  const beside = openDraft(b, { given: first });
  expect([peek(`${beside}title`), peek(`${beside}content`), peek(`${beside}path`)]).toEqual(["First", "more", "/shop"]);
  expect(openDraft(b, { given: first })).toBe(beside); // the same form again
  expect(peek(`${openDraft(b, {})}title`)).toBe("Begun on B");

  // Files alone are a draft too.
  const attached: Attached = { owner: "https://c.example.com#1", files: [{ id: 1, name: "a.png", type: "image/png", size: 1 }], pictured: true };
  keep(`${openDraft("https://c.example.com", {})}files`, attached);
  openDraft("https://c.example.com", { given: give("Third", null) });
  expect(peek(`${openDraft("https://c.example.com", {})}files`)).toEqual(attached);
  // They are one account's: another one, on the same server too, does not see them.
  expect(attachedOf(attached, "https://c.example.com#1")).toBe(attached);
  expect(attachedOf(attached, "https://c.example.com#2")).toEqual({ owner: "https://c.example.com#2", files: [], pictured: false });

  // With none begun it is the user's own: closed by mistake, the next form still has it.
  expect(openDraft(a, { given: second })).toBe(openDraft(a, {}));
  expect(peek(`${openDraft(a, {})}title`)).toBe("Second");
  expect(openDraft(a, { given: give("", null) })).toBe(openDraft(a, {}));
  expect(openDraft(a, { agentId: "x" })).not.toBe(openDraft(b, { agentId: "x" }));
});

test("headings of a ticket stay below those of the page, and code is left alone", () => {
  expect(demote("# One\n\n##### Five\n#tag\n```sh\n# a comment\n```\n## Two")).toBe("##### One\n\n##### Five\n#tag\n```sh\n# a comment\n```\n##### Two");
});

test("a time says its year only when it is not this one", () => {
  const now = new Date("2027-01-02T10:00:00");
  expect(shortTime("2027-01-01T09:05:00", "zh-CN", now)).toBe("1月1日 09:05");
  expect(shortTime("2026-12-29T09:05:00", "zh-CN", now)).toBe("2026年12月29日 09:05");
  expect(shortTime("2026-12-29T09:05:00", "en", now)).toContain("2026");
});

test("only a feature of a project that asks for it waits for the client", () => {
  const project = { ...ticket({}).project, needs_confirmation: true };
  expect(unconfirmed(ticket({ type: "feature", project }))).toBe(true);
  expect(unconfirmed(ticket({ type: "feature" }))).toBe(false);
  expect(unconfirmed(ticket({ type: "bug", project }))).toBe(false);
  expect(unconfirmed(ticket({ type: "feature", status: "accepted", project }))).toBe(false); // from before the project asked
  expect(unconfirmed(ticket({ type: "feature", project, confirmation: { by: "Boss", at: "2026-12-29T00:00:00Z", version: 1, evidence: null } }))).toBe(false);
});

test("a typed time is read back, and a day that does not exist is none", () => {
  const time = new Date(2026, 0, 31, 9, 5);
  expect(readTime(writeTime(time))).toEqual(time);
  expect(readTime("2026-1-31")).toEqual(new Date(2026, 0, 31));
  for (const wrong of ["", "yesterday", "2026-02-30 10:00", "2026-01-31 25:00", "2026-01-31 9", "0099-01-01"]) expect(readTime(wrong)).toBeNull();
});

/** An error as the app gets it from a handler of the daemon. */
const rpcError = (message: string) =>
  Object.assign(new Error(`Request failed: ${message} requestType=plugin.rpc.invoke.request code=handler_error`), { userMessage: `Request failed: ${message}` });

test("errors of the daemon are unwrapped", async () => {
  expect(await answer(() => Promise.reject(rpcError("bad_token")))).toEqual({ value: null, refused: "bad_token" });
  expect(await answer(() => Promise.reject(rpcError("工单当前是「待验收」。")))).toEqual({ value: null, refused: "工单当前是「待验收」。" });
  await expect(answer(() => Promise.reject(rpcError("unreachable")))).rejects.toThrow("unreachable");
});

test("a refusal replaces what was read, a lost connection leaves it", async () => {
  expect(await answer(async () => "tickets")).toEqual({ value: "tickets", refused: null });
  expect(await answer(() => Promise.reject(new Error("bad_token")))).toEqual({ value: null, refused: "bad_token" });
  await expect(answer(() => Promise.reject(new Error("unreachable")))).rejects.toThrow("unreachable");
});

test("one ticket that cannot be closed does not hold up the others of a release", async () => {
  const shop = ticket({}).project;
  const tickets = [ticket({ id: 1 }), ticket({ id: 2, project: { ...shop, id: 2, name: "Till" } }), ticket({ id: 3 })];
  expect(byProject(tickets).map(({ project, tickets }) => [project.name, tickets.map(({ id }) => id)])).toEqual([["Shop", [1, 3]], ["Till", [2]]]);
  const closed: number[] = [];
  const errors = await release(tickets, async ({ id }) => {
    if (id === 2) throw new Error("moved on");
    closed.push(id);
  });
  expect(closed).toEqual([1, 3]);
  expect(Object.keys(errors)).toEqual(["2"]);
});

test("what the user made of a text is for that text, and goes with its ticket alone", () => {
  const kept = { 1: { on: false }, 12: { text: "mine", of: "first" } };
  expect([textOf(kept[12], "first"), textOf(kept[12], "second"), textOf(kept[1], "first"), textOf(undefined, "x")]).toEqual(["mine", "second", "first", "x"]);
  expect(without(kept, [{ id: 1 }])).toEqual({ 12: kept[12] });
});

test("work on a ticket that was withdrawn can be ended, and only that", () => {
  const ends = (status: string, withdrawn_at: string | null) => actionsFor({ status, withdrawn_at }).some(({ name }) => name === "end");
  expect(["working", "review", "accepted", "ready", "done", "rejected"].map((status) => ends(status, "2026-12-31T00:00:00Z"))).toEqual([true, true, true, false, false, false]);
  expect(ends("working", null)).toBe(false);
  const held = (status: string) => actionsFor({ status, withdrawn_at: "2026-12-31T00:00:00Z" }).filter(readFirst).map(({ name }) => name);
  expect([held("working"), held("review"), held("accepted"), held("done")]).toEqual([["release", "end"], ["approve", "close", "end"], ["done", "end"], ["reopen"]]);
});
