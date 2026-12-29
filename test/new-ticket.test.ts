import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { draftFrom, forgetDraft, readDraft } from "../server/new-ticket";
import type { Paseo } from "../server/sessions";
import { ticket } from "./fixtures";

const connection = { url: "https://issues.example.com", token: "t" };
afterEach(() => vi.unstubAllGlobals());

test("a session writes a ticket for the project it works in", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "paseo-issues-new-"));
  execFileSync("git", ["init", "-q", cwd]);
  execFileSync("git", ["-C", cwd, "remote", "add", "origin", "git@github.com:acme/shop.git"]);
  vi.stubGlobal("fetch", async () => Response.json({ data: [{ ...ticket({}).project, key: "other", repo_url: null }, ticket({}).project] }));
  let status = "running";
  let answer = (_: object) => {};
  const run = vi.fn(() => new Promise((resolve) => (answer = resolve)));
  const paseo = { agents: { ref: () => ({ refresh: async () => ({}), run, cwd, get status() { return status; } }) } } as unknown as Paseo;
  const read = () => readDraft(paseo, connection, "a");

  expect((await read()).state).toBeNull();
  await expect(draftFrom(paseo, connection, "a", "English")).rejects.toThrow("agent_busy");
  status = "idle";
  await draftFrom(paseo, connection, "a", "English");
  await draftFrom(paseo, connection, "a", "English"); // asked twice, it writes once
  expect(run).toHaveBeenCalledTimes(1);
  expect(await read()).toMatchObject({ state: "writing", project: null });

  answer({ status: "idle", lastMessage: "# Export **times** out\n\nWith 90 days of orders.\n\n- a\n" });
  await vi.waitFor(async () => expect(await read()).toEqual({ state: "written", title: "Export times out", content: "With 90 days of orders.\n\n- a", project: "shop" }));
  // It was asked for this server: another one is not offered it.
  expect((await readDraft(paseo, { url: "https://other.example.com", token: "t" }, "a")).state).toBeNull();
  forgetDraft(connection, "a");
  expect((await read()).state).toBeNull();
});
