import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { draftFrom, forgetDraft, readDraft } from "../server/new-ticket";
import type { Paseo } from "../server/sessions";
import { draftIn, partsOf } from "../shared/draft";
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
  const run = vi.fn(async (_prompt: string) => undefined);
  const waitForFinish = () => new Promise((resolve) => (answer = resolve));
  const paseo = { agents: { ref: () => ({ refresh: async () => ({}), send: run, waitForFinish, cwd, get status() { return status; } }) } } as unknown as Paseo;
  const read = () => readDraft(paseo, connection, "a");

  expect((await read()).state).toBeNull();
  await expect(draftFrom(paseo, connection, "a", "English")).rejects.toThrow("agent_busy");
  status = "idle";
  await draftFrom(paseo, connection, "a", "English");
  await draftFrom(paseo, connection, "a", "English"); // asked twice, it writes once
  expect(run).toHaveBeenCalledTimes(1);
  expect(await read()).toMatchObject({ state: "writing", project: null });

  answer({ status: "idle", lastMessage: "# Export **times** out\n\nWith 90 days of orders.\n\n- a\n" });
  await vi.waitFor(async () => expect(await read()).toEqual({ state: "written", title: "Export times out", content: "With 90 days of orders.\n\n- a", context: "", type: null, project: "shop" }));
  // It was asked for this server: another one is not offered it.
  expect((await readDraft(paseo, { url: "https://other.example.com", token: "t" }, "a")).state).toBeNull();
  forgetDraft(connection, "a");
  expect((await read()).state).toBeNull();

  // Told the projects and which one its folder is, it may say that the conversation was about another.
  status = "idle";
  await draftFrom(paseo, connection, "a", "English");
  const prompt = run.mock.calls.at(-1)?.[0];
  expect(prompt).toContain('{"key":"other"');
  expect(prompt).toContain('works in "shop"');
  expect(prompt).toContain("no blocks that only this chat can draw");
  const wrote = async (text: string) => {
    answer({ status: "idle", lastMessage: text });
    await vi.waitFor(async () => expect((await read()).state).toBe("written"));
    const draft = await read();
    forgetDraft(connection, "a");
    await draftFrom(paseo, connection, "a", "English");
    return draft;
  };
  const tags = (project: string, type: string) => `<title>Export times out</title>\n<type>${type}</type>\n<project>${project}</project>\n<content>Ends a \`</content>\` early.\n\n- a</content>\n<context>Tried </context> twice.\n\nDecided b.</context>`;
  expect(await wrote(tags("other", "bug"))).toEqual({ state: "written", title: "Export times out", type: "bug", project: "other", content: "Ends a `</content>` early.\n\n- a", context: "Tried </context> twice.\n\nDecided b." });
  expect(await wrote(tags("gone", "wish"))).toMatchObject({ type: null, project: "shop" });
  expect(await wrote("<title>Only this</title>\n<content>And that</content>")).toMatchObject({ title: "Only this", content: "And that", context: "", project: "shop" });
});

test("the context never ends up in the content", () => {
  const secret = "Only for the team.";
  for (const answer of [
    `T\n<content>Text</content>\n<context>${secret}</context>`,
    `<title>T</title>\n<content>Text</content><context>${secret}`,
    `# T\n\nText\n\n<context>${secret}</context>`,
    `<title>T</title>\nText\n<context>${secret}</context>\n\`\`\``,
  ]) {
    expect(partsOf(answer)).toMatchObject({ title: "T", context: expect.stringContaining(secret) });
    expect(partsOf(answer).content).toContain("Text");
    expect(partsOf(answer).content).not.toContain(secret);
  }
  expect(partsOf("<title>T</title><content>Text</content><context></context>").context).toBe("");
  expect(partsOf("<title>T</title><content>Names `<context>` itself</content>\n<context>C</context>")).toMatchObject({ content: "Names `<context>` itself", context: "C" });
});

test("the chat shows a draft by its parts, while it is written too, and leaves other messages alone", () => {
  const whole = "<title>Export times out</title>\n<type>bug</type>\n<project>shop</project>\n<content>\nWith **90** days.\n</content>\n<context>\nTried a.\n</context>";
  expect(draftIn(whole, false)).toEqual({ title: "Export times out", type: "bug", project: "shop", content: "With **90** days.", context: "Tried a." });
  // However far it has come, no part of a tag shows, and nothing is in the wrong place.
  for (let end = 1; end <= whole.length; end++) {
    const now = draftIn(whole.slice(0, end), true);
    if (!now) continue;
    expect(Object.values(now).join("")).not.toMatch(/[<>]/);
    expect("With **90** days.".startsWith(now.content)).toBe(true);
    expect("Tried a.".startsWith(now.context)).toBe(true);
  }
  expect(draftIn(whole.slice(0, whole.indexOf("90") + 2), true)?.content).toBe("With **90");
  for (const other of ["Answer with <title>a</title> <type>b</type>", "<title>Page</title>\n<body>", "# Export times out", ""]) expect(draftIn(other, false)).toBeNull();
});
