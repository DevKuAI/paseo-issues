import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Runs once around all tests. The developer's git config stays out: with `core.fsmonitor` on, every
 * test repository left a git daemon behind, until macOS had no file watchers left for other programs.
 * Everything the tests write goes to one folder, which is removed at the end.
 */
export default function setup() {
  const root = mkdtempSync(join(tmpdir(), "paseo-issues-test-"));
  process.env.TMPDIR = root;
  process.env.PASEO_HOME = join(root, "paseo"); // never the developer's own
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  return () => rmSync(root, { recursive: true, force: true });
}
