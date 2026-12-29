import { afterEach, expect, test, vi } from "vitest";
import { begin, poll } from "../server/login";

afterEach(() => vi.unstubAllGlobals());

/** Answers of the server in turn, by path. */
function server(answers: Record<string, () => Response>) {
  const sent: { path: string; auth: string | undefined; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (address: string, init: { headers: Record<string, string>; body?: string }) => {
    const path = address.replace("https://issues.example.com/api/v1", "");
    sent.push({ path, auth: init.headers.Authorization, body: init.body && JSON.parse(init.body) });
    return (answers[path] ?? (() => Response.json({ message: "no" }, { status: 404 })))();
  });
  return sent;
}

test("a computer shows the code, waits, and has its token once", async () => {
  let token: string | null = null;
  const sent = server({
    "/devices": () => Response.json({ secret: "s", code: "ABCD-2345", path: "/admin/p/computer" }, { status: 201 }),
    "/devices/token": () => Response.json({ token }),
    "/me": () => Response.json({ id: 1, name: "Ann", role: "member" }),
  });
  expect(await begin("https://issues.example.com/")).toEqual({ code: "ABCD-2345", page: "https://issues.example.com/admin/p/computer" });
  expect(await poll()).toBeNull();
  token = "secret-token";
  expect(await poll()).toEqual({ connection: { url: "https://issues.example.com", token }, me: { id: 1, name: "Ann", role: "member" } });
  expect(sent.at(-1)).toMatchObject({ path: "/me", auth: "Bearer secret-token" });
  expect(sent[0]?.auth).toBeUndefined();
  await expect(poll()).rejects.toThrow("login_expired");
});

test("the page is the server's own, and an old server says so", async () => {
  server({ "/devices": () => Response.json({ secret: "s", code: "ABCD-2345", path: "//evil.example.com/x" }, { status: 201 }) });
  expect((await begin("https://issues.example.com")).page).toBe("https://issues.example.com/evil.example.com/x");
  server({});
  await expect(begin("https://issues.example.com")).rejects.toThrow("too_old");
  await expect(begin("http://issues.example.com")).rejects.toThrow("bad_url");
});

test("a code that ran out ends it, a lost connection does not", async () => {
  const answers: Record<string, () => Response> = { "/devices": () => Response.json({ secret: "s", code: "ABCD-2345", path: "/x" }, { status: 201 }) };
  server(answers);
  await begin("https://issues.example.com");
  answers["/devices/token"] = () => {
    throw new Error("offline");
  };
  await expect(poll()).rejects.toThrow("unreachable");
  for (const status of [429, 503]) {
    answers["/devices/token"] = () => Response.json({ message: "later" }, { status });
    await expect(poll()).rejects.toThrow("unreachable");
  }
  answers["/devices/token"] = () => Response.json({ message: "gone" }, { status: 410 });
  await expect(poll()).rejects.toThrow("login_expired");
});

test("a token that was handed out is kept until its user is known", async () => {
  let tokens = 0;
  const answers: Record<string, () => Response> = {
    "/devices": () => Response.json({ secret: "s", code: "ABCD-2345", path: "/x" }, { status: 201 }),
    "/devices/token": () => Response.json({ token: `token-${++tokens}` }),
    "/me": () => {
      throw new Error("offline");
    },
  };
  server(answers);
  await begin("https://issues.example.com");
  await expect(poll()).rejects.toThrow("unreachable");
  for (const status of [429, 503]) {
    answers["/me"] = () => Response.json({ message: "later" }, { status });
    await expect(poll()).rejects.toThrow("unreachable");
  }
  answers["/me"] = () => Response.json({ id: 1, name: "Ann", role: "member" });
  expect((await poll())?.connection.token).toBe("token-1");
});
