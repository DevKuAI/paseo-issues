import { expect, test } from "vitest";
import { actionsFor, canStart } from "../client/actions";
import { answer } from "../client/messages";
import en from "../client/locales/en.json";
import zhCN from "../client/locales/zh-CN.json";
import { ERROR_CODES, STATUSES, inScope } from "../shared/contracts";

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

test("someone else's ticket can only be commented on, unless by an admin", () => {
  const theirs = { status: "review", assignee: { id: 2, name: "B" } };
  expect(actionsFor(theirs, { id: 1, role: "member" }).map(({ name }) => name)).toEqual(["comment"]);
  expect(actionsFor(theirs, { id: 1, role: "admin" }).map(({ name }) => name)).toEqual(["approve", "return", "close", "comment"]);
  expect(actionsFor({ ...theirs, status: "invented" }, { id: 2, role: "member" }).map(({ name }) => name)).toEqual(["comment"]);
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
