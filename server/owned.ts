import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { DATA_DIR, writePrivate } from "./connection";

type Labels = Readonly<Record<string, string>>;

/**
 * Which ticket each session was started for, by the agent's id, as this plugin wrote it down. Labels only
 * help to find sessions: with Paseo's own tools an agent can start another one under any label, and would
 * have the tools of any ticket.
 */
const FILE = join(DATA_DIR, "sessions.json");
const REMEMBERED = 2000;
const START_LABEL = "paseo-issues.start";

let loaded: Promise<Map<string, Labels>> | null = null;
const all = () =>
  (loaded ??= readFile(FILE, "utf8")
    .then((text) => new Map(z.array(z.tuple([z.string(), z.record(z.string(), z.string())])).parse(JSON.parse(text))))
    .catch(() => new Map()));

let writing: Promise<void> = Promise.resolve();

/** Sessions about to be started, by a secret that is good for one. */
const expected = new Map<string, Labels>();

/** The labels to start a session with, for it to be known as this ticket's when it opens. `forget` is for when it did not start. */
export function expectSession(labels: Labels): { labels: Labels; forget(): void } {
  const secret = randomUUID();
  expected.set(secret, labels);
  return { labels: { ...labels, [START_LABEL]: secret }, forget: () => void expected.delete(secret) };
}

/** What a session was started for, null for one that this plugin did not start. */
export async function ownLabels(agentId: string, asked: Labels = {}): Promise<Labels | null> {
  const secret = asked[START_LABEL];
  const fresh = secret ? expected.get(secret) : undefined;
  if (secret && fresh) {
    expected.delete(secret);
    await remember(agentId, fresh);
  }
  return (await all()).get(agentId) ?? null;
}

export async function remember(agentId: string, labels: Labels): Promise<void> {
  const known = await all();
  known.set(agentId, labels);
  for (const id of known.keys()) {
    if (known.size <= REMEMBERED) break;
    known.delete(id);
  }
  // One after the other, each with all that is known by then: of two at once the older would win else.
  // Without the file it is known until the daemon restarts, which is better than no session.
  writing = writing.then(() => writePrivate(FILE, JSON.stringify([...known]))).catch(() => undefined);
  await writing;
}
