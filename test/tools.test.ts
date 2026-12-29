import { afterEach, expect, test, vi } from "vitest";
import { TICKET_LABEL } from "../shared/contracts";
import { ticket } from "./fixtures";

const url = "http://127.0.0.1:8000";
let connected = url;
vi.mock("../server/connection", async (original) => ({ ...(await original<object>()), requireConnection: async () => ({ url: connected, token: "t" }) }));

afterEach(() => {
  connected = url;
  vi.unstubAllGlobals();
});

async function call(name: string, input: object) {
  const { ticketTools } = await import("../server/tools");
  const sent: { address: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (address: string, init: { body?: string }) => {
    sent.push({ address, body: JSON.parse(init.body ?? "{}") });
    return Response.json(ticket({ id: 12 }));
  });
  const tool = ticketTools({ [TICKET_LABEL]: `${url}#12` }).find((item) => item.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  await tool.execute(input as never, { agent: { provider: "claude", cwd: "/" } } as never);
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

test("submitting leads to review and no further", async () => {
  const [sent] = await call("ticket_submit", { summary: "fixed", verification: "tests pass" });
  expect(sent?.address).toBe(`${url}/api/v1/tickets/12/status`);
  expect(sent?.body).toMatchObject({ status: "review", public: false });
  expect(sent?.body.note).toContain("fixed\n\ntests pass");
});

test("after connecting to another server the session's ticket is out of reach", async () => {
  connected = "https://other.example.com";
  await expect(call("ticket_comment", { body: "x" })).rejects.toThrow("no longer connected");
});
