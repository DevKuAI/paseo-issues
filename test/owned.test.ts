import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";

const ticket = { "paseo-issues.ticket": "https://issues.example.com#12" };

beforeEach(() => {
  vi.stubEnv("PASEO_HOME", mkdtempSync(join(tmpdir(), "paseo-issues-")));
  vi.resetModules();
});

test("a session is a ticket's only when this plugin started it", async () => {
  const { expectSession, ownLabels } = await import("../server/owned");
  expect(await ownLabels("forged", ticket)).toBeNull();
  const { labels } = expectSession(ticket);
  // Whatever else it says by then, it is for what it was started for.
  expect(await ownLabels("mine", { ...labels, "paseo-issues.ticket": "https://issues.example.com#999" })).toEqual(ticket);
  expect(await ownLabels("copy", labels)).toBeNull(); // the secret is good for one
  expect(await ownLabels("mine")).toEqual(ticket);
});

test("it is still known after the daemon restarted", async () => {
  const first = await import("../server/owned");
  await first.ownLabels("mine", first.expectSession(ticket).labels);
  vi.resetModules();
  const second = await import("../server/owned");
  expect(await second.ownLabels("mine", ticket)).toEqual(ticket);
  expect(await second.ownLabels("forged", ticket)).toBeNull();
});

test("sessions that open at once are all written down", async () => {
  const { ownLabels, expectSession } = await import("../server/owned");
  const ids = Array.from({ length: 20 }, (_, n) => `s${n}`);
  await Promise.all(ids.map((id) => ownLabels(id, expectSession(ticket).labels)));
  vi.resetModules();
  const later = await import("../server/owned");
  expect(await Promise.all(ids.map((id) => later.ownLabels(id)))).toEqual(ids.map(() => ticket));
});

test("one that did not start leaves nothing to use", async () => {
  const { expectSession, ownLabels } = await import("../server/owned");
  const { labels, forget } = expectSession(ticket);
  forget();
  expect(await ownLabels("late", labels)).toBeNull();
});
