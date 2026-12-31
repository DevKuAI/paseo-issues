import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { waitWith } from "../server/ask";
import { askForNote, assign, prepare } from "../server/handover";
import { askForReply, forgetReply, replyOf } from "../server/reply";
import { remember } from "../server/owned";
import type { Paseo } from "../server/sessions";
import { TICKET_LABEL } from "../shared/contracts";
import { started, ticket } from "./fixtures";

const connection = { url: "https://issues.example.com", token: "t" };
let origin: string;
let cwd: string;
let sent: { address: string; body: Record<string, unknown> }[];
let id = 500;
const ann = { id: 7, name: "Ann" };
/** Who started on the ticket last. */
let starter: { id: number; name: string };
/** The branch of the ticket at hand. */
let work: string;

const git = (at: string, ...args: string[]) =>
  execFileSync("git", ["-C", at, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", ...args], { stdio: "pipe" }).toString().trim();

const send = vi.fn(async () => undefined);

/** A daemon with one session on the ticket, which stands in `cwd`. */
const daemon = (status = "idle", reply: () => Promise<object> = async () => ({ status: "idle", lastMessage: "Left: the styles." })) =>
  ({
    agents: {
      list: async () => ({ entries: [{ agent: { id: "a", title: "t", status, cwd, createdAt: "2026-12-29" } }] }),
      ref: () => ({ send, waitForFinish: reply }),
    },
  }) as unknown as Paseo;
const nobody = { agents: { list: async () => ({ entries: [] }) } } as unknown as Paseo;

/** Another ticket, with the session on it. */
const another = async () => {
  await remember("a", { [TICKET_LABEL]: `${connection.url}#${++id}` });
  return id;
};

beforeEach(async () => {
  await another();
  work = `ticket/${id}`;
  sent = [];
  starter = ann;
  const root = mkdtempSync(join(tmpdir(), "paseo-issues-handover-"));
  origin = join(root, "origin.git");
  cwd = join(root, "clone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["clone", "-q", origin, cwd], { stdio: "pipe" });
  git(cwd, "checkout", "-q", "-b", "main");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "one");
  git(cwd, "push", "-q", "origin", "main");
  git(cwd, "checkout", "-q", "-b", work);
  git(cwd, "commit", "-q", "--allow-empty", "-m", "work");
  vi.stubGlobal("fetch", async (address: string, init: { method: string; body?: string }) => {
    if (init.method === "POST") sent.push({ address, body: JSON.parse(init.body ?? "{}") });
    if (address.endsWith("/projects")) return Response.json({ data: [{ id: 1, members: [{ id: 8, name: "Ben" }] }, { id: 2, members: [{ id: 9, name: "Cy" }] }] });
    return Response.json(address.endsWith("/me") ? { id: 7, name: "Ann", role: "member" } : ticket({ id, events: [started(ann), started(starter, 2)] }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const input = (change: { push?: { branch: string; head: string } | null; note?: string } = {}) => ({ server: connection.url, id, userId: 8, note: "", push: { branch: work, head: git(cwd, "rev-parse", "HEAD") }, ...change });

test("what can go along is shown first, with the people of that project", async () => {
  writeFileSync(join(cwd, "new"), "");
  const found = await prepare(daemon(), connection, id);
  expect(found).toMatchObject({ people: [{ id: 8, name: "Ben" }], work: { branch: work, uncommitted: 1, pushed: false }, canWrite: true, draft: null });
  expect(await prepare(nobody, connection, id)).toMatchObject({ work: null, canWrite: false });
});

test("no branch but the ticket's own is offered or pushed", async () => {
  for (const other of ["main", "feature/other", "ticket/1"]) {
    git(cwd, "checkout", "-q", "-B", other);
    expect((await prepare(daemon(), connection, id)).work).toBeNull();
    await expect(assign(input({ push: { branch: other, head: git(cwd, "rev-parse", "HEAD") } }), daemon(), connection)).rejects.toThrow("work_changed");
  }
  expect(sent).toHaveLength(0);

  // Not even when the project's own branch is named like it.
  vi.stubGlobal("fetch", async (address: string) =>
    Response.json(address.endsWith("/projects") ? { data: [] } : address.endsWith("/me") ? { id: 7, name: "Ann", role: "member" } : ticket({ id, events: [started(ann)], project: { ...ticket({}).project, default_branch: work } })),
  );
  git(cwd, "checkout", "-q", "-B", work);
  expect((await prepare(daemon(), connection, id)).work).toBeNull();
  await expect(assign(input(), daemon(), connection)).rejects.toThrow("work_changed");
});

test("the branch is on origin before the colleague hears of it, and nothing else", async () => {
  git(cwd, "config", "push.followTags", "true");
  git(cwd, "tag", "-a", "draft", "-m", "mine");
  await assign(input({ note: "mind the styles" }), daemon(), connection);
  expect(git(origin, "rev-parse", work)).toBe(git(cwd, "rev-parse", "HEAD"));
  expect(git(origin, "tag")).toBe("");
  expect(sent).toEqual([{ address: `${connection.url}/api/v1/tickets/${id}/assignee`, body: { user_id: 8, note: "mind the styles", branch: work } }]);
  expect((await prepare(daemon(), connection, id)).work?.pushed).toBe(true);
});

test("without the user's word nothing is pushed", async () => {
  await assign(input({ push: null }), daemon(), connection);
  expect(() => git(origin, "rev-parse", "--verify", work)).toThrow();
  expect(sent[0]?.body).toEqual({ user_id: 8, note: "" });
});

test("changed work, or a push that fails, leaves the ticket where it is", async () => {
  writeFileSync(join(cwd, "new"), "");
  await expect(assign(input(), daemon(), connection)).rejects.toThrow("work_changed");
  await expect(assign(input({ push: { branch: "ticket/99", head: git(cwd, "rev-parse", "HEAD") } }), daemon(), connection)).rejects.toThrow("work_changed");
  git(cwd, "stash", "-u");
  git(cwd, "remote", "set-url", "origin", "https://ann:hunter2@127.0.0.1:1/x.git");
  const failed = await assign(input(), daemon(), connection).then(() => "", (error: Error) => error.message);
  expect(failed).toContain("git push");
  expect(failed).not.toContain("hunter2");
  expect(sent).toHaveLength(0);
});

test("only the commits the user saw are pushed", async () => {
  const seen = input();
  git(cwd, "commit", "-q", "--allow-empty", "-m", "later");
  await expect(assign(seen, daemon(), connection)).rejects.toThrow("work_changed");
  expect(() => git(origin, "rev-parse", "--verify", work)).toThrow();
});

test("once a colleague has started on it, what is left here is not handed over", async () => {
  starter = { id: 8, name: "Ben" };
  expect(await prepare(daemon(), connection, id)).toMatchObject({ work: null, canWrite: false, people: [{ id: 8, name: "Ben" }] });
  await expect(askForNote(daemon(), connection, id)).rejects.toThrow("no_session");
  await expect(assign(input(), daemon(), connection)).rejects.toThrow("work_changed");
  await assign(input({ push: null }), daemon(), connection);
  expect(sent.map(({ body }) => body)).toEqual([{ user_id: 8, note: "" }]);
});

test("the session writes the note while the user waits", async () => {
  let finish = (_: object) => {};
  const paseo = daemon("idle", () => new Promise((resolve) => (finish = resolve)));
  await askForNote(paseo, connection, id);
  expect((await prepare(paseo, connection, id)).draft).toEqual({ state: "writing", text: "" });
  finish({ status: "idle", lastMessage: "Left: the styles." });
  await vi.waitFor(async () => expect((await prepare(paseo, connection, id)).draft).toEqual({ state: "written", text: "Left: the styles." }));

  // It writes one thing at a time: the answer to one request would be taken for that to another.
  const both = await another();
  let end = (_: object) => {};
  const slow = daemon("idle", () => new Promise((resolve) => (end = resolve)));
  await askForNote(slow, connection, both);
  await expect(askForReply(slow, connection, both, "a")).rejects.toThrow("agent_busy");
  end({ status: "idle", lastMessage: "x" });
  await vi.waitFor(async () => expect((await prepare(slow, connection, both)).draft?.state).toBe("written"));
  await askForReply(daemon(), connection, both, "a");
  await vi.waitFor(() => expect(replyOf(connection, both, "a")?.state).toBe("written"));

  await expect(askForNote(daemon("running"), connection, await another())).rejects.toThrow("agent_busy");
  await expect(askForNote(nobody, connection, await another())).rejects.toThrow("no_session");
  await askForNote(daemon("idle", () => Promise.reject(new Error("gone"))), connection, await another());
  await vi.waitFor(async () => expect((await prepare(nobody, connection, id)).draft?.state).toBe("failed"));
});

test("a session answers on its ticket, and is waited for without the call that asked", async () => {
  const id = await another();
  // Paseo ends the client of a call with the call.
  const asking = daemon("idle", () => Promise.reject(new Error("Daemon client closed")));
  waitWith(daemon("idle", async () => ({ status: "idle", lastMessage: "Fixed and checked." })));
  await askForReply(asking, connection, id, "a");
  waitWith(undefined);
  await vi.waitFor(() => expect(replyOf(connection, id, "a")).toEqual({ state: "written", text: "Fixed and checked." }));
  expect(send).toHaveBeenLastCalledWith(expect.stringContaining("Write the answer"), { messageId: expect.any(String) });
  await expect(askForReply(daemon(), connection, id, "of another ticket")).rejects.toThrow("no_session");

  // Dropped while it is written, it does not come back.
  const dropped = await another();
  let end = (_: object) => {};
  await askForReply(daemon("idle", () => new Promise((resolve) => (end = resolve))), connection, dropped, "a");
  forgetReply(connection, dropped, "a");
  end({ status: "idle", lastMessage: "late" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(replyOf(connection, dropped, "a")).toBeNull();

  // Nor does one whose asking then fails.
  let refuse = (_: Error) => {};
  send.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
  const asking2 = askForReply(daemon(), connection, dropped, "a");
  await vi.waitFor(() => expect(replyOf(connection, dropped, "a")?.state).toBe("writing"));
  forgetReply(connection, dropped, "a");
  refuse(new Error("gone"));
  await expect(asking2).rejects.toThrow("gone");
  expect(replyOf(connection, dropped, "a")).toBeNull();

  send.mockRejectedValueOnce(new Error("no permission"));
  await expect(askForReply(daemon(), connection, dropped, "a")).rejects.toThrow("no permission");
  expect(replyOf(connection, dropped, "a")?.state).toBe("failed");
  expect(replyOf(connection, dropped, "b")).toBeNull(); // another session on the same ticket has its own
});

test("a session does not answer to what nobody has read yet", async () => {
  vi.stubGlobal("fetch", async () => Response.json(ticket({ id, status: "triage" })));
  send.mockClear();
  await expect(askForReply(daemon(), connection, id, "a")).rejects.toThrow("unread");
  expect(send).not.toHaveBeenCalled();
});
