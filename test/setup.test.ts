import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";

test("a developer's git config, whose file watcher would outlive the tests, stays out of them", () => {
  const settings = execFileSync("git", ["config", "--global", "--list"], { encoding: "utf8" });
  expect(settings).toBe("");
  expect(tmpdir()).toContain("paseo-issues-test-"); // the folder that is removed at the end
});
