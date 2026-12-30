import { createHash } from "node:crypto";
import { readFile, readdir, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { MAX_FILE_BYTES, type Ticket, type TicketFile } from "../shared/contracts";
import { type TicketApi, ticketApi } from "./api";
import { type Connection, DATA_DIR, fail, writePrivate } from "./connection";
import type { Paseo } from "./sessions";

/** Copies of tickets' files for the agents of this host, outside every repository. */
const DIR = join(DATA_DIR, "files");
/** How long after its last use a copy is kept: it is fetched again when needed. */
const KEPT_MS = 30 * 24 * 60 * 60_000;
/** How long an agent or a start waits for files. The app gives up after 60 seconds, and a start does more than this. */
const WAIT_MS = 25_000;

/** Named by its id, since the name is someone else's words. What kind it is, programs tell by the ending. */
const pathOf = (server: string, { id, name }: TicketFile): string =>
  join(DIR, createHash("sha256").update(server).digest("hex").slice(0, 12), `${id}${/\.[a-z0-9]{1,5}$/iu.exec(name)?.[0].toLowerCase() ?? ""}`);

async function fetched(api: TicketApi, file: TicketFile): Promise<string> {
  const path = pathOf(api.url, file);
  const now = new Date();
  // A file never changes.
  const there = await utimes(path, now, now).then(() => true, () => false);
  if (!there) await writePrivate(path, await api.file(file.id));
  return path;
}

/** Fetches the files of a ticket, and says where they are. One that cannot be had in time is left out: the work goes on without it, and what still arrives is there the next time. */
export async function localFiles(api: TicketApi, ticket: Ticket, wait = WAIT_MS): Promise<Map<number, string>> {
  await dropOldFiles();
  const files = [...ticket.files, ...(ticket.events ?? []).flatMap((event) => event.files)];
  const found = new Map<number, string>();
  const all = Promise.all(files.map((file) => fetched(api, file).then((path) => found.set(file.id, path), () => undefined)));
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([all, new Promise((resolve) => (timer = setTimeout(resolve, wait)))]);
  clearTimeout(timer);
  return new Map(found);
}

/** Removes the copies nobody used for a while: tickets show other people's data. */
export async function dropOldFiles(): Promise<void> {
  const names = await readdir(DIR, { recursive: true }).catch(() => []);
  for (const name of names) {
    const path = join(DIR, name);
    const found = await stat(path).catch(() => null);
    if (found?.isFile() && Date.now() - found.mtimeMs > KEPT_MS) await rm(path, { force: true }).catch(() => undefined);
  }
}

/** The pictures that the user sent to a session, as far as they are still there, the last first. */
export async function picturesOf(paseo: Paseo, agentId: string) {
  const { timeline } = paseo.agents.ref(agentId);
  // Before Paseo 0.23 there is only one page, the last.
  const read = typeof timeline.fetchAll === "function" ? timeline.fetchAll() : timeline.refetch({ direction: "tail", limit: 200 });
  const { entries } = await read.catch(() => fail("no_session"));
  const sent = entries.flatMap(({ item }) => (item.type === "user_message" ? (item.images ?? []) : []));
  const there = await Promise.all(sent.map(async (image) => ({ ...image, size: image.path ? await stat(image.path).then((found) => (found.isFile() ? found.size : 0), () => 0) : 0 })));
  return there.filter(({ size }) => size > 0 && size <= MAX_FILE_BYTES).reverse();
}

/** Sends one of them to the ticket server. The app names it, and only the session says where it is. */
export async function sendPicture(paseo: Paseo, connection: Connection, agentId: string, id: string): Promise<TicketFile> {
  const picture = (await picturesOf(paseo, agentId)).find((one) => one.id === id);
  if (!picture) return fail("no_picture");
  return ticketApi(connection).upload(picture.fileName || `picture.${picture.mimeType.split("/")[1] ?? "png"}`, await readFile(picture.path));
}
