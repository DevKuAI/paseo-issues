import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { draftFrom, forgetDraft, readDraft } from "../server/new-ticket";
import type { Paseo } from "../server/sessions";
import { draftIn, draftText, partsOf } from "../shared/draft";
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
  await vi.waitFor(async () => expect(await read()).toEqual({ state: "written", title: "Export times out", content: "With 90 days of orders.\n\n- a", context: "", type: null, project: "shop", at: expect.any(Number), outdated: false }));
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
  expect(await wrote(tags("other", "bug"))).toMatchObject({ state: "written", title: "Export times out", type: "bug", project: "other", content: "Ends a `</content>` early.\n\n- a", context: "Tried </context> twice.\n\nDecided b." });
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

const draft = "# Export times out\n\n`bug` · `shop`\n\nWith **90** days.\n\n### Done when\n\n- a\n\n## Conversation context\n\nTried a.\n\n### Open\n\nb";
const parts = { title: "Export times out", type: "bug", project: "shop", content: "With **90** days.\n\n### Done when\n\n- a", context: "Tried a.\n\n### Open\n\nb" };

test("a draft is Markdown that reads well by itself, and is taken apart by its headings", () => {
  expect(partsOf(draft)).toEqual(parts);
  expect(partsOf(draft.replace("Conversation context", "**对话上下文**：").replace(" · `shop`", ""))).toEqual({ ...parts, project: "" });
  // A rule before the context belongs to neither.
  expect(partsOf(draft.replace("\n\n## Con", "\n\n---\n\n## Con"))).toEqual(parts);
  // Without the line of the type all of it is content, but never the context.
  expect(partsOf(draft.replace("`bug` · `shop`\n\n", ""))).toEqual({ ...parts, type: "", project: "" });
  // Text that only speaks of tags is no draft of the older form.
  expect(partsOf(draft.replace("**90** days", "a <content> tag")).context).toBe(parts.context);
});

test("the chat shows a draft as a card, while it is written too, and leaves other messages alone", () => {
  expect(draftIn(draft, false)).toEqual(parts);
  expect(draftIn("<title>Export times out</title>\n<type>bug</type>\n<project>shop</project>\n<content>\nx\n</content>\n<context>\ny\n</context>", false)).toEqual({ title: "Export times out", type: "bug", project: "shop", content: "x", context: "y" });
  // However far it has come, the context and its heading do not show in the content.
  let shown = 0;
  for (let end = 1; end <= draft.length; end++) {
    const now = draftIn(draft.slice(0, end), true);
    if (!now) continue;
    shown++;
    expect(parts.content.startsWith(now.content)).toBe(true);
    expect(parts.context.startsWith(now.context)).toBe(true);
  }
  expect(shown).toBeGreaterThan(50);
  for (const other of ["# Export times out\n\nWith 90 days.", "Say `bug` · `shop`", "# A\n\n`npm test` · `shop`", "## A\n\n`bug`", ""]) expect(draftIn(other, false)).toBeNull();
});

test("a ticket is read from where it begins, and an answer without one is none", () => {
  expect(draftText(`Here it is:\n\n${draft}`)).toBe(draft);
  expect(draftText("<title>T</title>")).toBe("<title>T</title>");
  expect(draftText("Nice weather today.")).toBeNull();
  expect(draftText("1\n2\n3")).toBeNull();
});
