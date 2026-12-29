import { afterEach, expect, test, vi } from "vitest";
import { ticketApi } from "../server/api";
import { onChange } from "../server/changes";
import { ticket } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

test("open screens hear of every change this host makes, and of no read or refusal", async () => {
  let status = 200;
  vi.stubGlobal("fetch", async () => Response.json(ticket({}), { status }));
  const api = ticketApi({ url: "https://issues.example.com", token: "t" });
  const heard = vi.fn();
  const gone = new AbortController();
  onChange(gone.signal, heard);

  await api.ticket(12);
  status = 409;
  await expect(api.move(12, "working")).rejects.toThrow();
  expect(heard).not.toHaveBeenCalled();
  status = 200;
  await api.move(12, "working");
  expect(heard).toHaveBeenCalledTimes(1);

  gone.abort();
  await api.comment(12, "x");
  expect(heard).toHaveBeenCalledTimes(1);
});
