import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TICKET_LABEL } from "../shared/contracts";
import { ticket } from "./fixtures";

const url = "http://127.0.0.1:8000";
let connected = url;
const ann = { id: 7, name: "Ann" };
let stored = ticket({});
/** What a call did, in turn. */
let order: string[];
let refused: boolean;
vi.mock("../server/connection", async (original) => ({ ...(await original<object>()), requireConnection: async () => ({ url: connected, token: "t" }) }));

beforeEach(() => {
  [order, refused] = [[], false];
  stored = ticket({ id: 12, status: "working", assignee: ann });
});
afterEach(() => {
  connected = url;
  vi.unstubAllGlobals();
});

async function call(name: string, input: object) {
  const { ticketTools } = await import("../server/tools");
  const setMetadata = async () => {
    order.push("metadata");
    throw new Error("old host");
  };
  const sent: { address: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (address: string, init: { method: string; body?: string }) => {
    if (address.endsWith("/me")) return Response.json({ ...ann, role: "admin" });
    if (init.method === "POST") {
      if (refused) return Response.json({ message: "no" }, { status: 409 });
      order.push("sent");
      sent.push({ address, body: JSON.parse(init.body ?? "{}") });
    }
    return Response.json(stored);
  });
  const tool = ticketTools({ [TICKET_LABEL]: `${url}#12` }).find((item) => item.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  await tool.execute(input as never, { agent: { id: "a", provider: "claude", cwd: "/" }, paseo: { agents: { ref: () => ({ setMetadata }) } } } as never);
  return sent;
}

test("an agent can read, note and submit, and nothing more", async () => {
  const { ticketTools } = await import("../server/tools");
  expect(ticketTools({}).map((tool) => tool.name)).toEqual(["ticket_read", "ticket_comment", "ticket_submit"]);
});

test("a note stays inside the team and says that an agent wrote it", async () => {
  expect(await call("ticket_comment", { body: "found it" })).toEqual([
    { address: `${url}/api/v1/tickets/12/comments`, body: { body: "found it\n\n`agent · claude`", public: false } },
  ]);
});

test("only a session whose work was submitted counts as the one to review", async () => {
  await call("ticket_submit", { summary: "fixed", verification: "tests pass" });
  expect(order).toEqual(["sent", "metadata"]);
  [order, refused] = [[], true];
  await expect(call("ticket_submit", { summary: "x", verification: "y" })).rejects.toThrow("no");
  expect(order).toEqual([]);
});

test("submitting leads to review and no further", async () => {
  const [sent] = await call("ticket_submit", { summary: "fixed", verification: "tests pass" });
  expect(sent?.address).toBe(`${url}/api/v1/tickets/12/status`);
  expect(sent?.body).toMatchObject({ status: "review", public: false });
  expect(sent?.body.note).toContain("fixed\n\ntests pass");
});

test("a session whose ticket was handed over can read it, and no more, even an admin's", async () => {
  for (const change of [{ assignee: { id: 8, name: "Ben" } }, { status: "ready" }, { status: "review" }]) {
    stored = { ...ticket({ id: 12, status: "working", assignee: ann }), ...change };
    await expect(call("ticket_comment", { body: "x" })).rejects.toThrow("no longer being worked on");
    await expect(call("ticket_submit", { summary: "x", verification: "y" })).rejects.toThrow("no longer being worked on");
    expect(await call("ticket_read", {})).toEqual([]);
  }
});

test("after connecting to another server the session's ticket is out of reach", async () => {
  connected = "https://other.example.com";
  await expect(call("ticket_comment", { body: "x" })).rejects.toThrow("no longer connected");
});
