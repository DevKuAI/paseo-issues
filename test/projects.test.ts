import { isGitHubHost, parseGitRemoteLocation } from "@getpaseo/protocol/git-remote";
import { expect, test } from "vitest";
import { localPath, matchedPath, remoteKey } from "../server/projects";

/** Paseo's rule for a whole repository, as its daemon applies it with this parser. */
function paseoKey(url: string): string | null {
  const remote = parseGitRemoteLocation(url);
  if (!remote) return null;
  return `remote:${remote.host}${remote.port ? `:${remote.port}` : ""}/${isGitHubHost(remote.host) ? remote.path.toLowerCase() : remote.path}`;
}

test.each([
  ["https://github.com/Acme/shop.git", "remote:github.com/acme/shop"],
  ["https://github.com/acme/shop/", "remote:github.com/acme/shop"],
  ["git@github.com:acme/shop.git", "remote:github.com/acme/shop"],
  ["ssh://git@github.com:22/acme/shop.git", "remote:github.com/acme/shop"],
  ["git@codeup.example.com:6a3d/team/finance.git", "remote:codeup.example.com/6a3d/team/finance"],
  ["https://git.example.com:8443/Team/Shop.git", "remote:git.example.com:8443/Team/Shop"],
  ["ssh://git@git.example.com:2222/team/shop", "remote:git.example.com:2222/team/shop"],
  ["https://git.example.com/team/caf%C3%A9", "remote:git.example.com/team/café"],
  ["", null],
  ["shop", null],
  ["https://github.com", null],
  ["file:///srv/shop", null],
])("%s has the key Paseo gives it", (url, key) => {
  expect(remoteKey(url)).toBe(key);
  expect(paseoKey(url)).toBe(key);
});

test("only the very repository matches", () => {
  const local = [{ projectKey: "remote:git.example.com/team/shop", projectRootPath: "/code/shop" }, { projectRootPath: "/code/other" }];
  expect(matchedPath("git@git.example.com:team/shop.git", local)).toBe("/code/shop");
  expect(matchedPath("https://git.example.com:2222/team/shop", local)).toBeNull();
  expect(matchedPath("https://git.example.com/Team/Shop", local)).toBeNull();
  expect(matchedPath(null, local)).toBeNull();
});

test("the folder the user chose wins, on the server they chose it for", () => {
  const local = [{ projectKey: "remote:github.com/acme/shop", projectRootPath: "/code/shop" }];
  const project = { key: "shop", repo_url: "git@github.com:acme/shop.git" };
  const chosen = { "https://a.example.com#shop": "/code/fork" };
  expect(localPath("https://a.example.com", project, chosen, local)).toBe("/code/fork");
  expect(localPath("https://b.example.com", project, chosen, local)).toBe("/code/shop");
});
