import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Paseo } from "../server/sessions";
import { choices, launchConfig, textMark } from "../server/sessions";
import { ticketApi } from "../server/api";
import { release, start, take } from "../server/start";
import { TEXT_LABEL, TICKET_LABEL, type Ticket, preferences } from "../shared/contracts";
import { started, ticket } from "./fixtures";

const connection = { url: "https://issues.example.com", token: "t" };
const me = { id: 7, name: "Ann", role: "member" };
let stored: Ticket;
let moves: number;
let taker: { id: number; name: string };
let cwd: string;
let next = 0;

/** A daemon with one profile per case, and agents that can be made to fail. */
function daemon() {
  const created: { config: unknown; labels: unknown }[] = [];
  const worktrees: { baseBranch?: string; branchName?: string }[] = [];
  const state = { failing: false };
  const create = async (options: { config: unknown; labels: unknown }) => {
    if (state.failing) throw new Error("provider down");
    created.push(options);
    return { id: `agent-${created.length}` };
  };
  const workspace = { id: "wks", directory: cwd, agents: { create }, refresh: async () => ({}) };
  const paseo = {
    projects: { list: async () => ({ projects: [{ projectKey: "remote:github.com/acme/shop", projectRootPath: cwd }] }) },
    config: {
      get: async () => ({
        config: {
          agentProfiles: [
            { id: "full", name: "Full", provider: "claude", model: "opus", modeId: "auto", systemPrompt: "be brief", options: { fast: true }, featureValues: { fast: false, old: 1 } },
            { id: "empty", provider: "none" },
            { id: "bare", provider: "claude" },
            { id: "gone", provider: "other", model: "x" },
          ],
        },
      }),
    },
    providers: {
      waitForReady: async () => ({
        entries: [
          { provider: "claude", enabled: true, status: "ready", label: "Claude", defaultModeId: "auto", models: [{ id: "haiku", label: "Haiku" }, { id: "opus", label: "Opus", isDefault: true }] },
          { provider: "none", enabled: true, status: "ready", models: [] },
          { provider: "other", enabled: true, status: "unavailable", models: [] },
        ],
      }),
    },
    agents: { create },
    workspaces: {
      ref: () => workspace,
      create: async ({ source }: { source: { baseBranch?: string; branchName?: string } }) => {
        worktrees.push(source);
        return workspace;
      },
    },
  };
  return { paseo: paseo as unknown as Paseo, created, worktrees, state };
}

const input = (change: object = {}) => ({ server: connection.url, id: stored.id, requestId: `r${++next}`, choiceId: "profile:full", worktree: true, continueWork: true, instructions: "", read: null, ...change });
const settings = preferences.schema.parse({});

beforeEach(() => {
  // A number of its own for each test: what start remembers is for the life of the process.
  stored = ticket({ id: 100 + ++next });
  moves = 0;
  taker = me;
  cwd = mkdtempSync(join(tmpdir(), "paseo-issues-start-"));
  execFileSync("git", ["init", "-q", "-b", "main", cwd]);
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", "commit", "-q", "--allow-empty", "-m", "one"]);
  vi.stubGlobal("fetch", async (address: string, init: { method: string }) => {
    if (address.endsWith("/me")) return Response.json(me);
    if (init.method === "POST") {
      moves++;
      stored = { ...stored, status: "working", assignee: taker };
    }
    return Response.json(stored);
  });
});
afterEach(() => vi.unstubAllGlobals());

test("a start takes the ticket and brings the whole profile", async () => {
  const { paseo, created, worktrees } = daemon();
  await start(input(), connection, paseo, settings);
  expect(moves).toBe(1);
  expect(worktrees).toMatchObject([{ baseBranch: "refs/heads/main", branchName: `ticket/${stored.id}` }]);
  expect(created).toMatchObject([{ config: { provider: "claude/opus", modeId: "auto", systemPrompt: "be brief", options: { fast: true, old: 1 } }, labels: { [TICKET_LABEL]: `${connection.url}#${stored.id}`, [TEXT_LABEL]: textMark(stored) } }]);
});

test("asking again with the same request finds the session, a new request makes another", async () => {
  const { paseo, created } = daemon();
  const request = input();
  const first = await start(request, connection, paseo, settings);
  expect(await start(request, connection, paseo, settings)).toEqual(first);
  expect(created).toHaveLength(1);
  await start(input(), connection, paseo, settings);
  expect(created).toHaveLength(2);
});

test("two starts at once make one session", async () => {
  const { paseo, created } = daemon();
  const results = await Promise.allSettled([start(input(), connection, paseo, settings), start(input(), connection, paseo, settings)]);
  expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
  expect(created).toHaveLength(1);
});

test("after an agent failed to start, the next try uses the same worktree", async () => {
  const { paseo, created, worktrees, state } = daemon();
  state.failing = true;
  const request = input();
  await expect(start(request, connection, paseo, settings)).rejects.toThrow("provider down");
  state.failing = false;
  await start(request, connection, paseo, settings);
  expect(created).toHaveLength(1);
  expect(worktrees).toHaveLength(1);
  expect(moves).toBe(1);
});

test("a worktree left from another state of the project is not used again", async () => {
  const { paseo, worktrees, state } = daemon();
  state.failing = true;
  await expect(start(input(), connection, paseo, settings)).rejects.toThrow("provider down");
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", "commit", "-q", "--allow-empty", "-m", "two"]);
  state.failing = false;
  await start(input(), connection, paseo, settings);
  expect(worktrees).toHaveLength(2);
});

test("work that was handed over is carried on, unless the user starts anew", async () => {
  const { paseo, created, worktrees } = daemon();
  const run = (...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", ...args], { stdio: "pipe" });
  stored = { ...stored, branch: "ticket/7" };
  await expect(start(input(), connection, paseo, settings)).rejects.toThrow("no_work_branch");
  expect(moves).toBe(0);

  run("update-ref", "refs/remotes/origin/ticket/7", "HEAD");
  await start(input(), connection, paseo, settings);
  await start(input({ continueWork: false }), connection, paseo, settings);
  expect(worktrees.map(({ baseBranch }) => baseBranch)).toEqual(["refs/remotes/origin/ticket/7", "refs/heads/main"]);
  expect(worktrees[0]?.branchName).toBe(`ticket/${stored.id}`);
  expect((created as { prompt?: string }[]).map(({ prompt }) => prompt?.includes("pushed it as ticket/7"))).toEqual([true, false]);
  expect((created as { prompt?: string }[])[0]?.prompt).toContain("You have taken over");
});

test("a ticket that went to a colleague meanwhile is not worked on", async () => {
  const { paseo, created } = daemon();
  taker = { id: 8, name: "Ben" };
  await expect(start(input(), connection, paseo, settings)).rejects.toThrow("not_startable");
  expect(created).toHaveLength(0);
});

test("what cannot start does not take the ticket", async () => {
  const { paseo, created } = daemon();
  const colleague = { id: 8, name: "Ben" };
  const cases: [Partial<Ticket>, object, string][] = [
    [{ assignee: colleague }, {}, "not_startable"],
    [{ status: "working", assignee: colleague }, {}, "not_startable"],
    [{ status: "review", assignee: me }, {}, "not_startable"],
    [{ project: { ...stored.project, repo_url: null } }, {}, "no_local_project"],
    [{ project: { ...stored.project, default_branch: "develop" } }, {}, "no_base_branch"],
    [{}, { choiceId: "profile:gone" }, "no_model"],
    [{}, { choiceId: "" }, "no_model"],
  ];
  const untouched = stored;
  for (const [change, request, code] of cases) {
    stored = { ...untouched, ...change };
    await expect(start(input(request), connection, paseo, settings), code).rejects.toThrow(code);
  }
  const missing = { ...settings, projectPaths: { [`${connection.url}#shop`]: join(cwd, "gone") } };
  stored = untouched;
  await expect(start(input(), connection, paseo, missing)).rejects.toThrow("no_local_project");
  expect(moves).toBe(0);
  expect(created).toHaveLength(0);
});

test("a profile without a model runs the provider's default, one without a provider is not offered", async () => {
  const { paseo } = daemon();
  expect(await launchConfig(paseo, "profile:bare")).toMatchObject({ provider: "claude/opus" });
  expect(await launchConfig(paseo, "model:claude/haiku")).toEqual({ provider: "claude/haiku", modeId: "auto" });
  expect((await choices(paseo)).profiles.map(({ id }) => id)).toEqual(["profile:full", "profile:bare"]);
});

test("one still to be sorted out is marked ready first, unless a colleague has it", async () => {
  const steps: string[] = [];
  vi.stubGlobal("fetch", async (address: string, init: { method: string; body?: string }) => {
    if (address.endsWith("/me")) return Response.json(me);
    if (init.method === "POST") {
      const { status } = JSON.parse(init.body ?? "{}");
      steps.push(status);
      stored = { ...stored, status, assignee: status === "working" ? me : stored.assignee };
    }
    return Response.json(stored);
  });
  const { paseo, created } = daemon();
  stored = { ...stored, status: "triage", assignee: { id: 8, name: "Ben" } };
  await expect(start(input(), connection, paseo, settings)).rejects.toThrow("not_startable");
  expect(steps).toEqual([]);
  // Opened while it was ready, or before the last addition: nobody has read that.
  stored = { ...stored, assignee: null, events: [{ ...started(me, 5), kind: "comment" }] };
  await expect(start(input(), connection, paseo, settings)).rejects.toThrow("unread");
  await expect(start(input({ read: 4 }), connection, paseo, settings)).rejects.toThrow("changed_since");
  expect([steps, created]).toEqual([[], []]);
  await start(input({ read: 5 }), connection, paseo, settings);
  expect(steps).toEqual(["ready", "working"]);
  expect(created).toHaveLength(1);
});

test("a ticket is taken by hand only while it is ready and free", async () => {
  const api = ticketApi(connection);
  for (const change of [{ status: "review", assignee: me }, { status: "triage" }, { assignee: { id: 8, name: "Ben" } }]) {
    stored = { ...ticket({ id: 1 }), ...change };
    await expect(take(api, 1)).rejects.toThrow("not_startable");
  }
  expect(moves).toBe(0);
  stored = ticket({ id: 1 });
  await take(api, 1);
  expect(moves).toBe(1);
});

test("a ticket is released as the list showed it, or not at all", async () => {
  const listed = ticket({ id: 1, status: "accepted", events: [started(me, 4)] });
  const moved = vi.fn(async () => listed);
  const api = (found: Ticket) => ({ ticket: async () => found, move: moved }) as never;
  // Sent back and done anew, and accepted once more.
  for (const change of [{ status: "review" }, { updated_at: "2026-12-30T00:00:00Z" }]) await expect(release(api({ ...listed, ...change }), 1, listed.updated_at, "x")).rejects.toThrow("changed_since");
  expect(moved).not.toHaveBeenCalled();
  await release(api(listed), 1, listed.updated_at, "fixed");
  expect(moved).toHaveBeenCalledWith(1, "done", "", false, [], { seen: 4, outcome: "fixed" });
});
