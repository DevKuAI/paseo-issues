import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { preferences } from "../shared/contracts";
import { ticket } from "./fixtures";

const url = "https://issues.example.com";
const me = { id: 7, name: "Ann", role: "member" };

afterEach(() => vi.unstubAllGlobals());

test("a session that is started for a ticket opens with its tools, one that only says so does not", async () => {
  vi.stubEnv("PASEO_HOME", mkdtempSync(join(tmpdir(), "paseo-issues-")));
  vi.resetModules();
  const cwd = mkdtempSync(join(tmpdir(), "paseo-issues-"));
  let stored = ticket({ id: 12 });
  vi.stubGlobal("fetch", async (address: string, init: { method: string }) => {
    if (address.endsWith("/me")) return Response.json(me);
    if (init.method === "POST") stored = { ...stored, status: "working", assignee: me };
    return Response.json(address.includes("/tickets?") ? { data: [], next_cursor: null } : stored);
  });
  const { writeConnection } = await import("../server/connection");
  await writeConnection({ url, token: "t" });
  const hooks: Record<string, (payload: object) => Promise<{ tools: { name: string }[] } | undefined>> = {};
  const { default: contribute } = await import("../index.server");
  const stop = contribute({
    registerSettings: () => ({ read: async () => ({ status: "ready", values: preferences.schema.parse({}) }) }),
    handle: () => undefined,
    addHook: (name: string, run: (typeof hooks)[string]) => void (hooks[name] = run),
    notifications: { send: async () => ({ status: "sent" }) },
  } as never);
  const open = async (agentId: string, labels: Record<string, string>) => (await hooks["agent.open.before"]?.({ request: { agentId, labels, tools: [] } }))?.tools.map(({ name }) => name);

  // As the daemon does it: the session opens, by its new id, while it is being created.
  let opened: string[] | undefined;
  let given: Record<string, string> = {};
  const create = async ({ labels }: { labels: Record<string, string> }) => {
    given = labels;
    opened = await open("mine", labels);
    return { id: "mine" };
  };
  const paseo = {
    projects: { list: async () => ({ projects: [{ projectKey: "remote:github.com/acme/shop", projectRootPath: cwd }] }) },
    config: { get: async () => ({ config: {} }) },
    providers: { waitForReady: async () => ({ entries: [{ provider: "claude", enabled: true, status: "ready", models: [{ id: "opus", label: "Opus" }] }] }) },
    agents: { create },
  };
  const { start } = await import("../server/start");
  const input = { server: url, id: 12, requestId: "r", choiceId: "model:claude/opus", worktree: false, continueWork: false, instructions: "", read: null };
  await start(input, { url, token: "t" }, paseo as never, preferences.schema.parse({}));
  expect(opened).toEqual(["ticket_read", "ticket_comment", "ticket_submit"]);
  expect(await open("mine", {})).toHaveLength(3); // opened again later
  expect(await open("forged", given)).toBeUndefined();
  await stop?.();
});
