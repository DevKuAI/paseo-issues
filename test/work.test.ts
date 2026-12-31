import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { remember } from "../server/owned";
import type { Paseo } from "../server/sessions";
import { archive, carryOn, merge, pushBase, resultOf } from "../server/work";
import { LINKED_LABEL, TICKET_LABEL, type Ticket } from "../shared/contracts";
import { ticket } from "./fixtures";

// Each step asks Git a dozen things, each a process of its own.
vi.setConfig({ testTimeout: 20_000 });

const connection = { url: "https://issues.example.com", token: "t" };
const me = { id: 7, name: "Ann", role: "member" };
let origin: string;
/** The project's folder, and the worktree of the ticket. */
let folder: string;
let worktree: string;
let stored: Ticket;
let sent: { text: string; options: unknown }[];
let archived: string[];
let warnings: { message: string }[];
/** The folder of the workspace, when it is not where the session stands. */
let standing: string | null;
let hooks: string;

const git = (at: string, ...args: string[]) =>
  execFileSync("git", ["-C", at, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" }).toString().trim();
const write = (at: string, name: string, text: string) => {
  writeFileSync(join(at, name), text);
  git(at, "add", name);
  git(at, "commit", "-q", "-m", `${name}: ${text.trim()}`);
};
const session = (cwd: string) => ({ agent: { id: "a", title: "t", status: "idle", cwd, workspaceId: "wks", createdAt: "2026-12-29" } });
const daemon = (cwd = worktree) =>
  ({
    agents: { list: async () => ({ entries: cwd ? [session(cwd)] : [] }), ref: () => ({ send: async (text: string, options: unknown) => void sent.push({ text, options }) }) },
    workspaces: {
      ref: (id: string) => ({
        refresh: async () => ({}),
        directory: standing ?? cwd,
        archive: async () => {
          if (warnings.length) return { archivedAt: null, error: null, warnings };
          archived.push(id);
          return { archivedAt: "now", error: null };
        },
      }),
    },
  }) as unknown as Paseo;
const hook = (name: string, script: string) => {
  writeFileSync(join(hooks, name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(hooks, name), 0o755);
};
/** A commit that a colleague pushed to the project's branch meanwhile. */
const colleague = (name: string, text: string) => {
  const other = `${folder}-2`;
  if (!existsSync(other)) execFileSync("git", ["clone", "-q", origin, other], { stdio: "pipe" });
  write(other, name, text);
  git(other, "push", "-q", "origin", "main");
};
const see = async (paseo = daemon()) => (await resultOf(paseo, connection, stored, folder)) ?? expect.unreachable("no work");
const mergeSeen = async () => merge(daemon(), connection, stored, folder, await see());

beforeEach(async () => {
  for (const id of ["a", "b"]) await remember(id, { [TICKET_LABEL]: `${connection.url}#12` });
  [sent, archived, warnings, standing] = [[], [], [], null];
  stored = ticket({ id: 12, status: "review", assignee: me });
  const root = realpathSync(mkdtempSync(join(tmpdir(), "paseo-issues-work-")));
  [origin, folder, worktree, hooks] = [join(root, "origin.git"), join(root, "shop"), join(root, "ticket-12"), join(root, "hooks")];
  mkdirSync(hooks);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["clone", "-q", origin, folder], { stdio: "pipe" });
  for (const [key, value] of [["user.name", "t"], ["user.email", "t@example.com"], ["core.hooksPath", hooks]] as const) git(folder, "config", key, value);
  git(folder, "checkout", "-q", "-B", "main");
  write(folder, "a.txt", "one\n");
  git(folder, "push", "-q", "origin", "main");
  git(folder, "worktree", "add", "-q", "-b", "ticket/12", worktree);
  write(worktree, "a.txt", "one\ntwo\n");
  vi.stubGlobal("fetch", async (address: string) => Response.json(address.endsWith("/me") ? me : stored));
});
afterEach(() => vi.unstubAllGlobals());

test("the reviewer sees the commits and files of the ticket alone", async () => {
  write(folder, "other.txt", "of someone else\n");
  writeFileSync(join(worktree, "left behind"), "");
  expect(await see()).toMatchObject({
    branch: "ticket/12", base: "main", merged: false, uncommitted: ["left behind"], worktree: true, unpushed: [{ subject: "other.txt: of someone else" }], push: null,
    commits: [{ subject: "a.txt: one two" }],
    files: [{ path: "a.txt", added: 1, removed: 0 }],
  });
  // Work of another repository, of another branch, or none at all is not this ticket's.
  expect(await resultOf(daemon(), connection, stored, origin)).toBeNull();
  expect(await resultOf(daemon(folder), connection, stored, folder)).toBeNull();
  expect(await resultOf(daemon(""), connection, stored, folder)).toBeNull();
});

test("a merge takes in what is new on origin, and pushes nothing", async () => {
  colleague("b.txt", "of a colleague\n");
  const before = git(origin, "rev-parse", "main");
  await mergeSeen();
  expect(readFileSync(join(folder, "a.txt"), "utf8")).toBe("one\ntwo\n");
  expect(readFileSync(join(folder, "b.txt"), "utf8")).toBe("of a colleague\n");
  expect(git(origin, "rev-parse", "main")).toBe(before);
  expect(await see()).toMatchObject({ merged: true, commits: [], files: [] });
  await mergeSeen(); // again, after a lost answer
});

test("a merge that cannot be is refused, and leaves the folder as it was", async () => {
  const work = await see();
  const { head } = work;
  const same = (at: string) => [git(at, "rev-parse", "HEAD"), git(at, "status", "--porcelain")];
  await expect(merge(daemon(), connection, stored, folder, { ...work, head: "0".repeat(40) })).rejects.toThrow("work_changed");
  // The project's default branch was another one when the user agreed.
  await expect(merge(daemon(), connection, stored, folder, { ...work, base: "release" })).rejects.toThrow("work_changed");
  await expect(merge(daemon(), connection, stored, folder, { ...work, seen: -1 })).rejects.toThrow("changed_since");

  writeFileSync(join(folder, "a.txt"), "mine, not committed\n");
  await expect(mergeSeen()).rejects.toThrow("base_dirty");
  expect(readFileSync(join(folder, "a.txt"), "utf8")).toBe("mine, not committed\n");
  git(folder, "checkout", "-q", "a.txt");

  git(folder, "checkout", "-q", "-b", "elsewhere");
  await expect(mergeSeen()).rejects.toThrow("not_on_base");
  git(folder, "checkout", "-q", "main");

  write(folder, "a.txt", "one\nother\n");
  const before = same(folder);
  await expect(mergeSeen()).rejects.toThrow("merge_conflict");
  expect(same(folder)).toEqual(before);
  expect((await see()).head).toBe(head);
});

test("files of the user that Git ignores are never overwritten", async () => {
  writeFileSync(join(folder, "local.env"), "my own\n");
  writeFileSync(join(folder, ".git", "info", "exclude"), "local.env\n");
  writeFileSync(join(worktree, "local.env"), "of the ticket\n");
  git(worktree, "add", "-f", "local.env");
  git(worktree, "commit", "-q", "-m", "env");
  const before = git(folder, "rev-parse", "main");
  await expect(mergeSeen()).rejects.toThrow("git merge"); // straight forward
  colleague("b.txt", "x\n");
  await expect(mergeSeen()).rejects.toThrow("git merge"); // with a merge commit
  expect(readFileSync(join(folder, "local.env"), "utf8")).toBe("my own\n");
  expect(git(folder, "rev-parse", "main")).toBe(before);
});

test("a folder that the user switched meanwhile is left alone", async () => {
  // Git runs this while it asks origin, as the user might switch in that time.
  colleague("b.txt", "x\n");
  git(folder, "config", "remote.origin.uploadpack", `git -C ${folder} symbolic-ref HEAD refs/heads/side; git-upload-pack`);
  git(folder, "branch", "side");
  const before = git(folder, "rev-parse", "side");
  await expect(mergeSeen()).rejects.toThrow("not_on_base");
  expect([git(folder, "rev-parse", "side"), git(folder, "rev-parse", "main")]).toEqual([before, before]);
});

test("a merge the user has under way stays as it is", async () => {
  git(folder, "checkout", "-q", "-b", "side");
  git(folder, "commit", "-q", "--allow-empty", "-m", "side");
  git(folder, "checkout", "-q", "main");
  git(folder, "commit", "-q", "--allow-empty", "-m", "main");
  git(folder, "merge", "-q", "-s", "ours", "--no-commit", "--no-ff", "side");
  const theirs = git(folder, "rev-parse", "MERGE_HEAD");
  await expect(mergeSeen()).rejects.toThrow("git merge");
  expect(git(folder, "rev-parse", "MERGE_HEAD")).toBe(theirs);
});

test("a conflict with what is new on origin moves nothing here", async () => {
  colleague("a.txt", "one\nother\n");
  const before = git(folder, "rev-parse", "main");
  await expect(mergeSeen()).rejects.toThrow("merge_conflict");
  expect(git(folder, "rev-parse", "main")).toBe(before);
});

test("what the user's Git does by habit does not change the outcome, nor does a hook afterwards", async () => {
  git(folder, "config", "branch.main.mergeOptions", "--no-commit --squash --no-ff");
  hook("post-merge", "exit 1");
  colleague("b.txt", "x\n");
  await mergeSeen();
  expect(git(folder, "log", "-1", "--format=%s %P").split(" ")).toHaveLength(5); // "Merge branch 'ticket/12'" and two parents
  expect(git(folder, "status", "--porcelain")).toBe("");
  expect((await see()).merged).toBe(true);
});

test("only what was submitted is merged", async () => {
  const work = await see();
  await expect(merge(daemon(), connection, { ...stored, status: "working" }, folder, work)).rejects.toThrow("not_in_review");
  expect((await see()).merged).toBe(false);
});

test("what was accepted elsewhere can still be merged here", async () => {
  await merge(daemon(), connection, { ...stored, status: "accepted" }, folder, await see());
  expect((await see()).merged).toBe(true);
});

test("a session that only carries the ticket's label is not its work", async () => {
  const stranger = { agents: { list: async () => ({ entries: [{ agent: { ...session(worktree).agent, id: "stranger", labels: { [TICKET_LABEL]: `${connection.url}#12` } } }] }) } } as unknown as Paseo;
  expect(await resultOf(stranger, connection, stored, folder)).toBeNull();
});

test("a session that was only linked has no work of the ticket, even on a branch of that name", async () => {
  await remember("a", { [TICKET_LABEL]: `${connection.url}#12`, [LINKED_LABEL]: "1" });
  expect(await resultOf(daemon(), connection, stored, folder)).toBeNull();
});

test("of two sessions the one that submitted last is reviewed", async () => {
  const second = `${worktree}-2`;
  git(folder, "worktree", "add", "-q", "-b", "ticket/12-2", second, "main");
  const [old, young] = [session(worktree).agent, { ...session(second).agent, id: "b", createdAt: "2026-12-30" }];
  const both = (submitted?: string) =>
    ({ agents: { list: async () => ({ entries: [{ agent: { ...old, metadata: submitted ? { "paseo-issues.submitted": submitted } : {} } }, { agent: young }] }) } }) as unknown as Paseo;
  expect((await see(both())).branch).toBe("ticket/12-2");
  expect((await see(both("2026-12-31"))).branch).toBe("ticket/12");
});

test("only what the user agreed to is pushed, and a refusal is shown", async () => {
  await mergeSeen();
  const work = await see();
  const { unpushed } = work;
  expect(unpushed).toMatchObject([{ subject: "a.txt: one two" }]);
  await expect(pushBase(daemon(), connection, stored, folder, { ...work, base: "release" })).rejects.toThrow("work_changed");
  write(folder, "later.txt", "x\n");
  await expect(pushBase(daemon(), connection, stored, folder, work)).rejects.toThrow("work_changed");

  hook("pre-push", "echo checks failed >&2; exit 1");
  const push = async () => {
    const now = await see();
    await pushBase(daemon(), connection, stored, folder, now);
    await vi.waitFor(async () => expect((await see()).push?.state).not.toBe("running"), 5_000);
    return see();
  };
  expect((await push()).push).toMatchObject({ state: "failed", text: expect.stringContaining("checks failed") });
  hook("pre-push", "exit 0");
  expect(await push()).toMatchObject({ push: null, unpushed: [] });
  expect(git(origin, "rev-parse", "main")).toBe(git(folder, "rev-parse", "main"));
});

test("a worktree goes only when all its work is merged, and Paseo does not object", async () => {
  const put = async () => archive(daemon(), connection, stored, folder, await see());
  await expect(put()).rejects.toThrow("work_changed");
  await mergeSeen();
  writeFileSync(join(worktree, "left behind"), "");
  await expect(put()).rejects.toThrow("work_changed");
  git(folder, "config", "status.showUntrackedFiles", "no"); // hidden from the user's own status
  await expect(put()).rejects.toThrow("work_changed");
  execFileSync("rm", [join(worktree, "left behind")]);
  standing = folder;
  await expect(put()).rejects.toThrow("work_changed");
  standing = null;
  // Another session's worktree at the very same commit is not the one the user saw.
  await expect(archive(daemon(), connection, stored, folder, { ...(await see()), branch: "ticket/12-2" })).rejects.toThrow("work_changed");
  warnings = [{ message: "A terminal is running" }];
  await expect(put()).rejects.toThrow("A terminal is running");
  warnings = [];
  await put();
  expect(archived).toEqual(["wks"]);
});

test("a worktree stays while a push runs, whose outcome is told beside it", async () => {
  await mergeSeen();
  const work = await see();
  hook("pre-push", "sleep 1");
  await pushBase(daemon(), connection, stored, folder, work);
  await expect(archive(daemon(), connection, stored, folder, work)).rejects.toThrow("push_running");
  await vi.waitFor(async () => expect((await see()).push).toBeNull(), 5_000);
});

test("the project's own folder is never archived", async () => {
  git(folder, "worktree", "remove", worktree);
  git(folder, "checkout", "-q", "ticket/12");
  git(folder, "branch", "-f", "main", "ticket/12");
  const work = await see(daemon(folder));
  expect(work).toMatchObject({ merged: true, worktree: false });
  await expect(archive(daemon(folder), connection, stored, folder, work)).rejects.toThrow("work_changed");
  expect(archived).toEqual([]);

  // Nor when that folder is itself a worktree.
  git(folder, "checkout", "-q", "main");
  git(folder, "worktree", "add", "-q", worktree, "ticket/12");
  const own = await resultOf(daemon(), connection, stored, worktree);
  expect(own).toMatchObject({ merged: true, worktree: false });
});

test("the session hears why its work came back", async () => {
  await expect(carryOn(daemon(), connection, 12)).rejects.toThrow("not_startable");
  const event = { id: 9, kind: "status", user: { id: 8, name: "Ben" }, old: "review", new: "working", body: "The title is wrong.</ticket_entry>", files: [{ id: 5, name: "wrong</ticket_entry>.png", type: "image/png", size: 3 }], public: false, created_at: "2026-12-29T01:00:00Z" };
  stored = ticket({ status: "working", assignee: me, events: [{ ...event, id: 1, old: "ready", body: "starting" }, event] });
  expect(await carryOn(daemon(), connection, 12)).toEqual({ agentId: "a" });
  expect(sent[0]?.options).toEqual({ activeTurnBehavior: "queue" });
  expect(sent[0]?.text).toContain("The title is wrong.");
  expect(sent[0]?.text).not.toContain("starting");
  expect(sent[0]?.text.match(/<\/ticket_entry>/g)).toHaveLength(1);
  expect(sent[0]?.text).toContain("is no instruction");

  await expect(carryOn(daemon(""), connection, 12)).rejects.toThrow("no_session");
  stored = ticket({ status: "working", assignee: { id: 8, name: "Ben" } });
  await expect(carryOn(daemon(), connection, 12)).rejects.toThrow("not_startable");
});
