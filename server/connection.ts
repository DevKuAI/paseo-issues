import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { ErrorCode } from "../shared/contracts";

export const DATA_DIR = join(process.env.PASEO_HOME || join(homedir(), ".paseo"), "plugin-data", "paseo-issues");
const FILE = join(DATA_DIR, "connection.json");

const connection = z.object({ url: z.string(), token: z.string() });
export type Connection = z.infer<typeof connection>;

/** An error the client translates. */
export function fail(code: ErrorCode): never {
  throw new Error(code);
}

/** The server's address without a trailing slash. A token only travels encrypted, or within this machine. */
export function normalizeUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return fail("bad_url");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) fail("bad_url");
  if (url.username || url.password || url.search || url.hash) fail("bad_url");
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/** An address that someone, such as an agent that set this host up, left for the user to sign in at. */
export async function suggestedUrl(): Promise<string | null> {
  try {
    return normalizeUrl(z.object({ url: z.string() }).parse(JSON.parse(await readFile(join(DATA_DIR, "server.json"), "utf8"))).url);
  } catch {
    return null;
  }
}

let cached: Connection | null | undefined;

export async function readConnection(): Promise<Connection | null> {
  if (cached !== undefined) return cached;
  let text: string;
  try {
    text = await readFile(FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") cached = null;
    // Not to be read just now is read again next time.
    return null;
  }
  try {
    cached = connection.parse(JSON.parse(text));
  } catch {
    // A broken file is no connection: the user signs in again, and no session fails to open over it.
    cached = null;
  }
  return cached;
}

export async function requireConnection(): Promise<Connection> {
  return (await readConnection()) ?? fail("not_connected");
}

/** Written apart and moved into place, readable by this user alone. */
export async function writePrivate(file: string, content: string | Uint8Array): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const draft = `${file}.${randomUUID()}`;
  await writeFile(draft, content, { mode: 0o600 });
  await chmod(draft, 0o600);
  await rename(draft, file);
}

export async function writeConnection(next: Connection): Promise<void> {
  await writePrivate(FILE, JSON.stringify(next));
  cached = next;
}
