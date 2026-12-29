import type { Preferences } from "../shared/contracts";
import { pathKey } from "../shared/contracts";

const DEFAULT_PORTS: Record<string, string> = { "https:": "443", "http:": "80", "ssh:": "22" };
const GITHUB_HOSTS = ["github.com", "ssh.github.com"];

/**
 * The key Paseo gives a project with a Git remote, "remote:github.com/acme/shop": the same for the
 * HTTPS and the SSH form of an address, so that a checkout is found whichever was cloned. It must
 * follow Paseo's own rule to the letter (test/projects.test.ts compares them): a port that is not the
 * usual one counts, and upper case only means nothing on GitHub.
 */
export function remoteKey(repoUrl: string): string | null {
  const text = repoUrl.trim();
  const scp = text.includes("://") ? null : /^[^@]+@([^:]+):(.+)$/u.exec(text);
  let host: string;
  let path: string;
  let port = "";
  if (scp) {
    [, host = "", path = ""] = scp;
  } else {
    try {
      const url = new URL(text);
      const usual = DEFAULT_PORTS[url.protocol];
      if (!usual) return null;
      host = url.hostname;
      path = decodeURIComponent(url.pathname);
      port = url.port === usual ? "" : url.port;
    } catch {
      return null;
    }
  }
  host = host.trim().replace(/\.+$/u, "").toLowerCase();
  path = path.trim().replace(/^\/+|\/+$/gu, "").replace(/\.git$/u, "");
  if (!host || !path) return null;
  if (GITHUB_HOSTS.includes(host)) path = path.toLowerCase();
  return `remote:${host}${port && `:${port}`}/${path}`;
}

export type LocalProject = { projectKey?: string; projectRootPath: string };

/** The checkout of a ticket project's repository on this host. */
export function matchedPath(repoUrl: string | null, local: readonly LocalProject[]): string | null {
  const key = repoUrl ? remoteKey(repoUrl) : null;
  return (key && local.find((item) => item.projectKey === key)?.projectRootPath) || null;
}

/** Where to work on a project's tickets: in the folder the user chose for it, else in the one that matches. */
export function localPath(server: string, project: { key: string; repo_url: string | null }, chosen: Preferences["projectPaths"], local: readonly LocalProject[]): string | null {
  return chosen[pathKey(server, project.key)] || matchedPath(project.repo_url, local);
}
