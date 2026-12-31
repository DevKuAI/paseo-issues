import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test } from "vitest";
import { ticketApi } from "../server/api";
import { ticket } from "./fixtures";

let server: Server | undefined;
afterEach(() => server?.close());

async function serve(answer: (request: IncomingMessage, response: ServerResponse) => void) {
  server = createServer(answer);
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return ticketApi({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: "secret" });
}
const json = (response: ServerResponse, status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

test("pages are followed to the end", async () => {
  const seen: string[] = [];
  const api = await serve((request, response) => {
    seen.push(request.url ?? "");
    const second = request.url?.includes("cursor=next");
    json(response, 200, { data: [ticket({ id: second ? 2 : 1 })], next_cursor: second ? null : "next" });
  });
  const { tickets, truncated } = await api.tickets({ status: ["ready", "working"], assignee: "me" });
  expect(tickets.map(({ id }) => id)).toEqual([1, 2]);
  expect(truncated).toBe(false);
  expect(seen[0]).toContain("status=ready%2Cworking");
});

test("a server that never ends its pages is cut off, and says so", async () => {
  const api = await serve((_request, response) => json(response, 200, { data: [ticket({})], next_cursor: "again" }));
  expect((await api.tickets({ status: ["ready"] })).truncated).toBe(true);
});

test("refusals come in the server's words, the rest as codes", async () => {
  const replies: [number, unknown, string][] = [
    [401, { message: "Unauthenticated." }, "bad_token"],
    [409, { message: "工单当前是「待验收」" }, "工单当前是「待验收」"],
    [500, "oops", "HTTP 500"],
    [200, { hello: "world" }, "not_a_ticket_server"],
  ];
  for (const [status, body, message] of replies) {
    const api = await serve((_request, response) => json(response, status, body));
    await expect(api.me()).rejects.toThrow(message);
    server?.close();
  }
  await expect(ticketApi({ url: "http://127.0.0.1:1", token: "x" }).me()).rejects.toThrow("unreachable");
});

test("the token does not follow a redirect", async () => {
  let reached = 0;
  const api = await serve((request, response) => {
    if (request.url === "/elsewhere") reached++;
    response.writeHead(302, { location: "/elsewhere" }).end();
  });
  await expect(api.me()).rejects.toThrow("unreachable");
  expect(reached).toBe(0);
});

test("the type and the priority are changed, and an older server is said to be one", async () => {
  const sent: string[] = [];
  const api = await serve(async (request, response) => {
    for await (const chunk of request) sent.push(`${request.method} ${request.url} ${chunk}`);
    json(response, 200, ticket({ priority: "high" }));
  });
  expect((await api.sort(12, { priority: "high" })).priority).toBe("high");
  expect(sent).toEqual(['POST /api/v1/tickets/12 {"priority":"high"}']);
  server?.close();
  const old = await serve((_request, response) => json(response, 405, { message: "Method Not Allowed" }));
  await expect(old.sort(12, { priority: "high" })).rejects.toThrow("too_old");
});
