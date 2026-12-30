import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { writeConnection } from "../server/connection";
import { link, unlink } from "../server/link";
import { ownLabels, remember } from "../server/owned";
import { ticketTools } from "../server/tools";
import { type Paseo, SUBMITTED, ticketOf } from "../server/sessions";
import { LINKED_LABEL, TICKET_LABEL, type Ticket } from "../shared/contracts";
import { ticket } from "./fixtures";

const me = { id: 7, name: "Ann", role: "member" };
const connection = { url: "https://issues.example.com", token: "t" };
let stored: Ticket;
let moved: string[];
let agents = 0;
let cleared: object;

beforeEach(() => {
  stored = ticket({ id: 12, status: "ready", assignee: null });
  moved = [];
  vi.stubGlobal("fetch", async (address: string, init: { method: string; body?: string }) => {
    if (address.endsWith("/me")) return Response.json(me);
    if (init.method === "POST") {
      moved.push(JSON.parse(init.body ?? "{}").status);
      stored = { ...stored, status: "working", assignee: stored.assignee ?? me };
    }
    return Response.json(stored);
  });
});
afterEach(() => vi.unstubAllGlobals());

const session = (status = "idle") => {
  const id = `linked-${++agents}`;
  const labels: Record<string, string> = {};
  const reload = vi.fn(async () => ({}));
  const agent = { status, refresh: async () => ({}), reload, setMetadata: async (patch: object) => void (cleared = patch), update: async (patch: { labels: object }) => void Object.assign(labels, patch.labels) };
  return { id, labels, reload, paseo: { agents: { ref: () => agent } } as unknown as Paseo };
};

test("a session gets a ticket that waits, with its tools, and gives it back", async () => {
  const { id, labels, reload, paseo } = session();
  await link(paseo, connection, 12, id);
  expect(moved).toEqual(["working"]);
  expect(labels).toMatchObject({ [TICKET_LABEL]: `${connection.url}#12`, [LINKED_LABEL]: "1" });
  expect(ticketOf((await ownLabels(id)) ?? {}, connection.url)).toBe(12);
  expect(reload).toHaveBeenCalledTimes(1);
  await expect(link(paseo, connection, 13, id)).rejects.toThrow("already_linked");

  await unlink(paseo, id);
  expect(ticketOf((await ownLabels(id)) ?? {}, connection.url)).toBeNull();
  expect(labels[TICKET_LABEL]).toBe("");
  await link(paseo, connection, 12, id); // and may have one again
  expect(moved).toEqual(["working"]); // which was in work by now
});

test("a session in the middle of a turn is not cut off", async () => {
  const { id, reload, paseo } = session("running");
  await link(paseo, connection, 12, id);
  expect(reload).not.toHaveBeenCalled();
});

test("a colleague's ticket is not taken, and a session started for its ticket stays with it", async () => {
  stored = ticket({ id: 12, status: "ready", assignee: { id: 8, name: "Ben" } });
  const { id, labels, paseo } = session();
  await expect(link(paseo, connection, 12, id)).rejects.toThrow("not_startable");
  expect([moved, labels, await ownLabels(id)]).toEqual([[], {}, null]);

  await remember(id, { [TICKET_LABEL]: `${connection.url}#5` });
  await unlink(paseo, id);
  expect(ticketOf((await ownLabels(id)) ?? {}, connection.url)).toBe(5);
});

test("of two tickets chosen at once, one is taken", async () => {
  const { id, paseo } = session();
  const both = await Promise.allSettled([link(paseo, connection, 12, id), link(paseo, connection, 13, id)]);
  expect(both.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
  expect(moved).toEqual(["working"]);
});

test("a host that cannot link does not take the ticket", async () => {
  const old = { agents: { ref: () => ({ status: "idle", refresh: async () => ({}) }) } } as unknown as Paseo;
  await expect(link(old, connection, 12, "old")).rejects.toThrow("old_paseo");
  expect(moved).toEqual([]);
});

test("after unlinking, the tools it still holds do nothing, and a failed one can be tried again", async () => {
  await writeConnection(connection);
  const { id, labels, paseo } = session("running");
  await link(paseo, connection, 12, id);
  const comment = ticketTools(`${connection.url}#12`).find(({ name }) => name === "ticket_comment");
  const call = () => comment?.execute({ body: "x" } as never, { agent: { id, provider: "p", cwd: "/" }, paseo } as never);
  await call();
  const agent = paseo.agents.ref(id) as unknown as Record<"update" | "setMetadata", unknown>;
  for (const step of ["setMetadata", "update"] as const) {
    const works = agent[step];
    agent[step] = async () => Promise.reject(new Error("offline"));
    await expect(unlink(paseo, id)).rejects.toThrow("offline");
    expect(labels[TICKET_LABEL]).toBe(`${connection.url}#12`); // still there, to be tried again
    agent[step] = works;
  }
  await unlink(paseo, id);
  expect(labels[TICKET_LABEL]).toBe("");
  await expect(call()).rejects.toThrow("no longer has the ticket");
  expect(cleared).toEqual({ [SUBMITTED]: null });
  await link(paseo, connection, 13, id); // what began on one ticket does not go on with the next
  await expect(call()).rejects.toThrow("no longer has the ticket");
});
