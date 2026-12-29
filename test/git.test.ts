import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { defaultBranchOf, findBase, findHandover, freeBranch, isTicketBranch, whereabouts } from "../server/git";

let origin: string;
let cwd: string;
const git = (at: string, ...args: string[]) =>
  execFileSync("git", ["-C", at, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", ...args], { stdio: "pipe" }).toString().trim();
const baseRef = async (at: string, branch: string) => (await findBase(at, branch)).ref;
const commit = (at: string, text: string) => git(at, "commit", "--allow-empty", "-m", text);

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), "paseo-issues-git-"));
  origin = join(root, "origin");
  cwd = join(root, "clone");
  execFileSync("git", ["init", "-q", "-b", "main", origin]);
  commit(origin, "one");
  execFileSync("git", ["clone", "-q", origin, cwd], { stdio: "pipe" });
});

test("the default branch is what origin says, not what is checked out", async () => {
  git(cwd, "checkout", "-q", "-b", "feature/x");
  expect(await defaultBranchOf(cwd)).toBe("main");
  git(cwd, "remote", "set-head", "origin", "--delete");
  expect(await defaultBranchOf(cwd)).toBeNull();
});

test("a branch name that is taken gets a number", async () => {
  expect(await freeBranch(cwd, 12)).toBe("ticket/12");
  git(cwd, "branch", "ticket/12");
  expect(await freeBranch(cwd, 12)).toBe("ticket/12-2");
  // A colleague's branch that is known here is taken too.
  git(cwd, "update-ref", "refs/remotes/origin/ticket/12-2", "HEAD");
  expect(await freeBranch(cwd, 12)).toBe("ticket/12-3");
  expect(["ticket/12", "ticket/12-3", "ticket/123", "ticket/12-x", "feature/12", "main"].filter((name) => isTicketBranch(name, 12))).toEqual(["ticket/12", "ticket/12-3"]);
});

test("the newest state of the branch is the base", async () => {
  commit(origin, "pushed by a colleague");
  expect(await baseRef(cwd, "main")).toBe("refs/remotes/origin/main");
  expect(git(cwd, "rev-parse", "refs/remotes/origin/main")).toBe(git(origin, "rev-parse", "main"));

  git(cwd, "merge", "--ff-only", "origin/main");
  commit(cwd, "not pushed yet");
  expect(await baseRef(cwd, "main")).toBe("refs/heads/main");

  commit(origin, "pushed meanwhile");
  await expect(baseRef(cwd, "main")).rejects.toThrow("base_diverged");
});

test("a branch that is missing is not replaced by another", async () => {
  await expect(baseRef(cwd, "develop")).rejects.toThrow("no_base_branch");
  git(origin, "branch", "develop");
  expect(await baseRef(cwd, "develop")).toBe("refs/remotes/origin/develop");
  // Deleted there, it is gone, though this clone still remembers it.
  git(origin, "branch", "-D", "develop");
  await expect(baseRef(cwd, "develop")).rejects.toThrow("no_base_branch");
});

test("handed over work is what was pushed, not a branch of that name here", async () => {
  git(cwd, "branch", "ticket/12");
  await expect(findHandover(cwd, "ticket/12")).rejects.toThrow("no_work_branch");
  git(origin, "checkout", "-q", "-b", "ticket/12");
  commit(origin, "work");
  expect(await findHandover(cwd, "ticket/12")).toEqual({ ref: "refs/remotes/origin/ticket/12", commit: git(origin, "rev-parse", "ticket/12") });
  const address = git(cwd, "remote", "get-url", "origin");
  git(cwd, "remote", "set-url", "origin", "/nowhere");
  expect((await findHandover(cwd, "ticket/12")).commit).toBe(git(origin, "rev-parse", "ticket/12"));
  git(cwd, "remote", "set-url", "origin", address);
  git(origin, "checkout", "-q", "main");
  git(origin, "branch", "-D", "ticket/12");
  await expect(findHandover(cwd, "ticket/12")).rejects.toThrow("no_work_branch");
});

test("without a reachable origin the last known state counts", async () => {
  git(cwd, "remote", "set-url", "origin", "/nowhere");
  commit(cwd, "local");
  expect(await baseRef(cwd, "main")).toBe("refs/heads/main");
});

test("a submission says where the work is, and what is not committed", async () => {
  expect(await whereabouts(cwd)).toMatch(/^main @ [0-9a-f]{7,}$/);
  writeFileSync(join(cwd, "a"), "");
  expect(await whereabouts(cwd)).toMatch(/, 1 uncommitted file$/);
  expect(await whereabouts(tmpdir())).toBeNull();
});
