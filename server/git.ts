import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fail } from "./connection";

const run = promisify(execFile);
const FETCH_MS = 20_000;

async function git(cwd: string, args: readonly string[], timeout?: number): Promise<string | null> {
  try {
    return (await run("git", ["-C", cwd, ...args], { timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })).stdout.trim();
  } catch {
    return null;
  }
}
const has = async (cwd: string, ref: string) => (await git(cwd, ["show-ref", "--verify", ref])) !== null;
const contains = async (cwd: string, ref: string, older: string) => (await git(cwd, ["merge-base", "--is-ancestor", older, ref])) !== null;

/** A branch name for the ticket that the repository does not have yet: ticket/12, then ticket/12-2. */
export async function freeBranch(cwd: string, id: number): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `ticket/${id}` : `ticket/${id}-${n}`;
    if (!(await has(cwd, `refs/heads/${name}`))) return name;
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

export const headOf = (cwd: string, ref = "HEAD"): Promise<string | null> => git(cwd, ["rev-parse", "--verify", `${ref}^{commit}`]);

/** "ticket/12 @ 1a2b3c4, 2 uncommitted files": where the work of a session is. null outside Git. */
export async function whereabouts(cwd: string): Promise<string | null> {
  const commit = await git(cwd, ["rev-parse", "--short", "HEAD"]);
  if (commit === null) return null;
  const branch = (await git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"])) ?? "detached";
  const changed = ((await git(cwd, ["status", "--porcelain"])) ?? "").split("\n").filter(Boolean).length;
  return `${branch} @ ${commit}${changed ? `, ${changed} uncommitted file${changed > 1 ? "s" : ""}` : ""}`;
}
