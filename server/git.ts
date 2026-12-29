import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Result, Work } from "../shared/contracts";
import { fail } from "./connection";

const run = promisify(execFile);
const FETCH_MS = 20_000;
const PUSH_MS = 60_000;
const MERGE_MS = 30_000;
const MAX_OUTPUT = 64 * 1024 * 1024;

/** What Git answers. It throws rather than let a failure pass for an empty answer. */
const read = async (cwd: string, args: readonly string[]): Promise<string> =>
  (await run("git", ["-C", cwd, ...args], { maxBuffer: MAX_OUTPUT, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })).stdout.trim();
/** The same, for questions that Git may well have no answer to. */
const git = (cwd: string, args: readonly string[]): Promise<string | null> => read(cwd, args).catch(() => null);
const has = async (cwd: string, ref: string) => (await git(cwd, ["show-ref", "--verify", ref])) !== null;
const contains = async (cwd: string, ref: string, older: string) => (await git(cwd, ["merge-base", "--is-ancestor", older, ref])) !== null;

/** Whether a branch is one of a ticket's, as `freeBranch` names them. */
export const isTicketBranch = (branch: string, id: number): boolean => new RegExp(`^ticket/${id}(-\\d+)?$`).test(branch);

/** A branch name for the ticket that is free here and, as far as known, on origin: ticket/12, then ticket/12-2. */
export async function freeBranch(cwd: string, id: number): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `ticket/${id}` : `ticket/${id}-${n}`;
    if (!(await has(cwd, `refs/heads/${name}`)) && !(await has(cwd, `refs/remotes/origin/${name}`))) return name;
  }
}

/** Brings origin's branch up to date here. False when origin answered that it has no such branch; without an answer, true. */
async function fetchBranch(cwd: string, branch: string): Promise<boolean> {
  const refs = `+refs/heads/${branch}:refs/remotes/origin/${branch}`;
  try {
    await run("git", ["-C", cwd, "fetch", "--quiet", "--no-tags", "origin", refs], { timeout: FETCH_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } });
    return true;
  } catch (error) {
    return !/couldn't find remote ref/i.test((error as { stderr?: string }).stderr ?? "");
  }
}

export type Base = { ref: string; commit: string };

/**
 * Where a ticket's branch starts: the project's branch in its newest state, on origin or here with
 * commits not pushed yet. It never settles for another branch: without the branch, or when the two
 * went apart, the user has to say what is right. Without a network the last known state of origin
 * counts.
 */
export async function findBase(cwd: string, branch: string): Promise<Base> {
  const local = `refs/heads/${branch}`;
  const remote = `refs/remotes/origin/${branch}`;
  const onOrigin = await fetchBranch(cwd, branch);
  const [hasLocal, hasRemote] = await Promise.all([has(cwd, local), onOrigin && has(cwd, remote)]);
  const choose = async (): Promise<string> => {
    if (!hasRemote) return hasLocal ? local : fail("no_base_branch");
    if (!hasLocal || (await contains(cwd, remote, local))) return remote;
    return (await contains(cwd, local, remote)) ? local : fail("base_diverged");
  };
  const ref = await choose();
  return { ref, commit: (await headOf(cwd, ref)) ?? fail("no_base_branch") };
}

/**
 * Where handed over work is: the branch as it was pushed, never one of the same name here. Without a
 * network the last known state counts, but once origin says that it is gone it is.
 */
export async function findHandover(cwd: string, branch: string): Promise<Base> {
  const ref = `refs/remotes/origin/${branch}`;
  const commit = (await fetchBranch(cwd, branch)) ? await headOf(cwd, ref) : null;
  return { ref, commit: commit ?? fail("no_work_branch") };
}

export const headOf = (cwd: string, ref = "HEAD"): Promise<string | null> => git(cwd, ["rev-parse", "--verify", `${ref}^{commit}`]);

/** The files changed since the last commit, whatever the user's Git hides by habit. The names come unquoted. */
export const changes = async (cwd: string): Promise<string[]> =>
  (await read(cwd, ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=normal", "--ignore-submodules=none"])).split("\0").filter(Boolean).map((line) => line.replace(/^.?.? /u, ""));

/** The branch checked out in a folder, and whether a colleague could get at all of it. null without one. */
export async function stateOf(path: string): Promise<Work | null> {
  const branch = await git(path, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!branch) return null;
  const [head, remote, uncommitted] = await Promise.all([headOf(path), headOf(path, `refs/remotes/origin/${branch}`), changes(path)]);
  return head === null ? null : { path, branch, head, uncommitted: uncommitted.length, pushed: head === remote };
}

/** Runs a command that changes something. What Git says when it fails is for the user to read. */
async function change(cwd: string, args: readonly string[], timeout: number): Promise<void> {
  try {
    await run("git", ["-C", cwd, ...args], { timeout, maxBuffer: MAX_OUTPUT, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  } catch (error) {
    const { stderr, stdout } = error as { stderr?: string; stdout?: string };
    const said = stderr?.trim() || stdout?.trim() || (error as Error).message;
    // A remote's address may carry a password. What went wrong comes last, after what a hook printed.
    throw new Error(`git ${args[0]}: ${said.replace(/\/\/[^/@\s]+@/g, "//").slice(-1000)}`);
  }
}

/** Pushes a branch to origin under its own name: that branch alone, whatever the user's Git adds by habit, and never by force. */
export const pushBranch = (cwd: string, branch: string, commit: string, timeout = PUSH_MS): Promise<void> =>
  change(cwd, ["push", "--no-follow-tags", "--recurse-submodules=no", "origin", `${commit}:refs/heads/${branch}`], timeout);

/** The address as it is configured, which is what Paseo goes by, not as `insteadOf` rewrites it. */
export const originOf = (cwd: string): Promise<string | null> => git(cwd, ["config", "--get", "remote.origin.url"]);

/** The branch origin starts from, as far as this clone knows, else the one that is checked out. */
export async function defaultBranchOf(cwd: string): Promise<string | null> {
  const head = await git(cwd, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  return head?.replace(/^origin\//, "") || (await git(cwd, ["branch", "--show-current"])) || null;
}

/** Whether two folders are checkouts of one repository on this host. */
export async function sameRepository(one: string, other: string): Promise<boolean> {
  const [a, b] = await Promise.all([one, other].map((cwd) => git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"])));
  return Boolean(a) && a === b;
}

/** The top folder of the checkout that a folder is in. */
export const checkoutOf = (cwd: string): Promise<string> => read(cwd, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);

/** Whether a checkout can go while the repository and the project's folder stay: a worktree, and not that folder. */
export async function isSpare(cwd: string, folder: string): Promise<boolean> {
  const [own, common, top, kept] = await Promise.all([
    read(cwd, ["rev-parse", "--path-format=absolute", "--git-dir"]),
    read(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
    checkoutOf(cwd),
    checkoutOf(folder),
  ]);
  return own !== common && top !== kept;
}

const commitsOf = async (cwd: string, range: string): Promise<Result["commits"]> =>
  (await read(cwd, ["log", "--format=%h%x09%s", range]))
    .split("\n")
    .filter(Boolean)
    .map((line) => ({ id: line.slice(0, line.indexOf("\t")), subject: line.slice(line.indexOf("\t") + 1) }));

/** What a branch has that the base does not, both as they are on this host. null when one of them is not there. */
export async function compare(cwd: string, base: string, branch: string): Promise<Omit<Result, "branch" | "base" | "uncommitted" | "worktree" | "push"> | null> {
  const [into, from] = [`refs/heads/${base}`, `refs/heads/${branch}`];
  const [baseHead, head] = await Promise.all([headOf(cwd, into), headOf(cwd, from)]);
  if (!baseHead || !head) return null;
  const upstream = `refs/remotes/origin/${base}`;
  const [commits, stat, unpushed] = await Promise.all([
    commitsOf(cwd, `${baseHead}..${head}`),
    // -z leaves names as they are, and a renamed file as one removed and one added.
    read(cwd, ["diff", "--numstat", "-z", "--no-renames", "--no-ext-diff", `${baseHead}...${head}`]),
    (await has(cwd, upstream)) ? commitsOf(cwd, `${upstream}..${baseHead}`) : null,
  ]);
  const count = (text = "") => (text === "-" ? null : Number(text));
  return {
    head,
    baseHead,
    merged: await contains(cwd, baseHead, head),
    commits,
    files: stat.split("\0").filter(Boolean).map((line) => {
      const [added, removed, ...path] = line.split("\t");
      return { path: path.join("\t"), added: count(added), removed: count(removed) };
    }),
    unpushed,
  };
}

/** The commit in which both histories are, made without touching any folder, and so without the hooks for a commit. */
async function joined(cwd: string, base: string, head: string, branch: string): Promise<string> {
  if (await contains(cwd, head, base)) return head;
  if (await contains(cwd, base, head)) return base;
  const tree = await run("git", ["-C", cwd, "merge-tree", "--write-tree", "--no-messages", base, head], { timeout: MERGE_MS }).then(
    ({ stdout }) => stdout.trim(),
    // 1 is Git's word for a conflict; anything else is a failure.
    (error: { code?: unknown }) => (error.code === 1 ? fail("merge_conflict") : Promise.reject(error)),
  );
  const signed = (await git(cwd, ["config", "--type=bool", "--get", "commit.gpgSign"])) === "true";
  return read(cwd, ["commit-tree", ...(signed ? ["-S"] : []), tree, "-p", base, "-p", head, "-m", `Merge branch '${branch}'`]);
}

/**
 * Takes a commit of a ticket's branch into the project's branch, along with what is new on origin, in the
 * folder that has it checked out. The result is made first and the folder only goes forward to it, so
 * there is no half-done merge to undo: Git refuses when files of the user, ignored ones too, are in the way.
 */
export async function mergeInto(cwd: string, base: string, head: string, branch: string): Promise<void> {
  const ready = async () => {
    if ((await git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"])) !== base) fail("not_on_base");
    if ((await read(cwd, ["status", "--porcelain", "--untracked-files=no", "--ignore-submodules=none"])) !== "") fail("base_dirty");
  };
  await ready();
  const target = await joined(cwd, (await findBase(cwd, base)).commit, head, branch);
  // Asking origin takes a while, in which the user may have gone on in that folder.
  await ready();
  // A hook that runs after the merge may fail or take too long: what counts is where the branch is.
  const trouble = await change(cwd, ["merge", "--ff-only", "--no-squash", "--no-autostash", "--no-overwrite-ignore", target], MERGE_MS).catch((error: Error) => error);
  if (!(await contains(cwd, `refs/heads/${base}`, head))) throw trouble ?? new Error(`git merge: ${base} did not move`);
}

/** "ticket/12 @ 1a2b3c4, 2 uncommitted files": where the work of a session is. null outside Git. */
export async function whereabouts(cwd: string): Promise<string | null> {
  const commit = await git(cwd, ["rev-parse", "--short", "HEAD"]);
  if (commit === null) return null;
  const branch = (await git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"])) ?? "detached";
  const changed = (await changes(cwd)).length;
  return `${branch} @ ${commit}${changed ? `, ${changed} uncommitted file${changed > 1 ? "s" : ""}` : ""}`;
}
