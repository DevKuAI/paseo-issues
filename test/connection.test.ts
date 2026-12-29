import { mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";

test("a token travels encrypted or within this machine", async () => {
  const { normalizeUrl } = await import("../server/connection");
  expect(normalizeUrl(" https://issues.example.com/ ")).toBe("https://issues.example.com");
  expect(normalizeUrl("https://example.com/issues/")).toBe("https://example.com/issues");
  expect(normalizeUrl("http://127.0.0.1:8000")).toBe("http://127.0.0.1:8000");
  for (const bad of ["", "issues.example.com", "http://issues.example.com", "ftp://x", "https://u:p@example.com", "https://example.com/?a=1"]) {
    expect(() => normalizeUrl(bad), bad).toThrow("bad_url");
  }
});

test("a broken file is no connection, and signing in again mends it", async () => {
  const home = mkdtempSync(join(tmpdir(), "paseo-issues-"));
  vi.stubEnv("PASEO_HOME", home);
  const folder = join(home, "plugin-data", "paseo-issues");
  mkdirSync(folder, { recursive: true });
  for (const broken of ['{"url":"https://a","tok', '{"url":"https://a"}']) {
    writeFileSync(join(folder, "connection.json"), broken);
    vi.resetModules();
    const { readConnection, writeConnection } = await import("../server/connection");
    expect(await readConnection()).toBeNull();
    await writeConnection({ url: "https://a", token: "t" });
    expect(await readConnection()).toEqual({ url: "https://a", token: "t" });
  }
});

test("the saved token is readable by its owner alone", async () => {
  const home = mkdtempSync(join(tmpdir(), "paseo-issues-"));
  vi.stubEnv("PASEO_HOME", home);
  vi.resetModules();
  const { readConnection, writeConnection } = await import("../server/connection");
  expect(await readConnection()).toBeNull();
  await writeConnection({ url: "https://a", token: "t" });
  vi.resetModules();
  expect(await (await import("../server/connection")).readConnection()).toEqual({ url: "https://a", token: "t" });
  expect(statSync(join(home, "plugin-data", "paseo-issues", "connection.json")).mode & 0o777).toBe(0o600);
});
