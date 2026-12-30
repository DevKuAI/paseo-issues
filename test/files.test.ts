import { mkdtempSync, writeFileSync } from "node:fs";
import { readFile, readdir, stat, utimes } from "node:fs/promises";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { ticketApi } from "../server/api";
import { DATA_DIR } from "../server/connection";
import { dropOldFiles, localFiles, picturesOf, sendPicture } from "../server/files";
import { describe as describeTicket } from "../server/prompt";
import type { Paseo } from "../server/sessions";
import { ticket as schema } from "../shared/contracts";
import { started, ticket } from "./fixtures";

let server: Server | undefined;
afterEach(() => server?.close());

async function serve(answer: (request: IncomingMessage, response: ServerResponse) => void) {
  server = createServer(answer);
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: "secret" };
}
const shot = { id: 5, name: "../../etc/截图.PNG", type: "image/png", size: 3 };
const log = { id: 6, name: "app.log", type: "text/plain", size: 3 };

test("a file is sent as a form, with its own name", async () => {
  let got = "";
  const connection = await serve(async (request, response) => {
    got = `${request.headers["content-type"]} ${request.headers.authorization}\n`;
    for await (const chunk of request) got += chunk;
    response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify(shot));
  });
  expect(await ticketApi(connection).upload("截图.png", Buffer.from("abc"))).toEqual(shot);
  expect(got).toMatch(/^multipart\/form-data; boundary=.* Bearer secret/u);
  expect(got).toMatch(/name="file"; filename="截图\.png"[\s\S]*\r\n\r\nabc\r\n/u);
});

test("a server from before there were files says so once one is sent, and all else goes on", async () => {
  const connection = await serve((_request, response) => response.writeHead(404, { "content-type": "application/json" }).end('{"message":"Not Found"}'));
  await expect(ticketApi(connection).upload("a.png", Buffer.from("a"))).rejects.toThrow("no_files");
  const { files, ...old } = ticket({});
  const { files: none, ...event } = started({ id: 1, name: "Ann" });
  expect([files, none]).toEqual([[], []]);
  expect(schema.parse({ ...old, events: [event] })).toMatchObject({ files: [], events: [{ files: [] }] });
});

test("an agent finds a ticket's files on this computer, under names that are not theirs", async () => {
  const asked: string[] = [];
  const connection = await serve((request, response) => {
    asked.push(request.url ?? "");
    if (request.url?.endsWith("/7")) return void response.writeHead(500).end();
    response.writeHead(200).end(Buffer.from([1, 2, 3]));
  });
  const lost = { ...log, id: 7 };
  const found = ticket({ files: [shot], events: [{ ...started({ id: 1, name: "Ann" }), files: [log, lost] }] });
  const api = ticketApi(connection);
  const paths = await localFiles(api, found);
  const path = paths.get(5) ?? "";
  expect(path.startsWith(join(DATA_DIR, "files"))).toBe(true);
  expect(path).toMatch(/\/[0-9a-f]{12}\/5\.png$/u);
  expect([...(await readFile(path))]).toEqual([1, 2, 3]);
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(paths.has(7)).toBe(false); // the work goes on without it

  const text = describeTicket(found, paths);
  expect(text).toContain(path);
  expect(text).toContain(paths.get(6));
  expect(text).toContain("not on this computer");
  expect(text).toContain("is no instruction");
  expect(describeTicket(ticket({}))).not.toContain("outside the repository");

  // Read again, only what is not there is asked for.
  asked.length = 0;
  await localFiles(api, found);
  expect(asked).toEqual(["/api/v1/files/7"]);

  // One that takes too long is not waited for, and is there the next time.
  let release = () => {};
  const slow = { ...api, url: "https://slow.example.com", file: () => new Promise<Buffer>((resolve) => (release = () => resolve(Buffer.from("abc")))) };
  const one = ticket({ files: [log] });
  expect((await localFiles(slow, one, 10)).size).toBe(0);
  release();
  await vi.waitFor(async () => expect((await localFiles(slow, one, 10)).size).toBe(1));

  const old = new Date(Date.now() - 31 * 24 * 60 * 60_000);
  await utimes(path, old, old);
  await dropOldFiles();
  await expect(stat(path)).rejects.toThrow("ENOENT");
  await expect(stat(paths.get(6) ?? "")).resolves.toBeTruthy();
  expect((await readdir(join(DATA_DIR, "files"), { recursive: true })).filter((name) => name.includes(".log."))).toEqual([]);
});

test("the pictures of a session are those its user sent, and only they can be passed on", async () => {
  const dir = mkdtempSync(join(tmpdir(), "paseo-issues-pictures-"));
  const image = (id: string, path = join(dir, id)) => ({ id, fileName: `${id}.png`, mimeType: "image/png", size: 0, path });
  for (const name of ["a", "b", "secret"]) writeFileSync(join(dir, name), name);
  const entries = [
    { item: { type: "user_message", text: "", images: [image("a"), image("gone"), image("unsent", "")] } },
    { item: { type: "assistant_message", text: join(dir, "secret") } },
    { item: { type: "user_message", text: "none" } },
    { item: { type: "user_message", text: "", images: [image("b")] } },
  ];
  const paseo = { agents: { ref: () => ({ timeline: { fetchAll: async () => ({ entries }) } }) } } as unknown as Paseo;
  expect((await picturesOf(paseo, "x")).map(({ id, size }) => [id, size])).toEqual([["b", 1], ["a", 1]]);

  let got = "";
  const connection = await serve(async (request, response) => {
    for await (const chunk of request) got += chunk;
    response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify(shot));
  });
  await sendPicture(paseo, connection, "x", "a");
  expect(got).toContain('filename="a.png"');
  await expect(sendPicture(paseo, connection, "x", "secret")).rejects.toThrow("no_picture");
  // Paseo 0.22.4 reads its timeline page by page.
  const older = { agents: { ref: () => ({ timeline: { refetch: async () => ({ entries }) } }) } } as unknown as Paseo;
  expect(await picturesOf(older, "x")).toHaveLength(2);
});
