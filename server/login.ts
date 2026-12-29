import { hostname } from "node:os";
import { type Me } from "../shared/contracts";
import { Refusal, ticketApi, tooOld } from "./api";
import { type Connection, fail, normalizeUrl } from "./connection";

/** The request that waits for the user, with the secret that fetches its token, once. A new one takes its place. */
let waiting: { url: string; secret: string; token?: string } | null = null;

/** Too many requests, or trouble at the server, passes: it is asked again. */
const later = (error: unknown): never => {
  if (error instanceof Refusal && (error.status === 429 || error.status >= 500)) fail("unreachable");
  throw error;
};

/** Has the server let this computer in, and says what the user types in where. */
export async function begin(input: string): Promise<{ code: string; page: string }> {
  const url = normalizeUrl(input);
  const { secret, code, path } = await ticketApi({ url, token: "" })
    .askDevice(hostname().slice(0, 60) || "Paseo")
    .catch(tooOld);
  // The page is the server's own, whatever it answers.
  const page = new URL(`${url}/${path.replace(/^\/+/, "")}`);
  if (page.origin !== new URL(url).origin) fail("not_a_ticket_server");
  waiting = { url, secret };
  return { code, page: page.href };
}

/** The connection and its user once they typed the code in, null before. */
export async function poll(): Promise<{ connection: Connection; me: Me } | null> {
  const asked = waiting;
  if (!asked) return fail("login_expired");
  asked.token ??=
    (await ticketApi({ url: asked.url, token: "" })
      .deviceToken(asked.secret)
      .catch((error) => {
        if (!(error instanceof Refusal && error.status === 410)) return later(error);
        if (waiting === asked) waiting = null;
        return fail("login_expired");
      })) ?? undefined;
  if (!asked.token) return null;
  const connection = { url: asked.url, token: asked.token };
  // The token is handed out once, so it is kept until its user is known.
  const me = await ticketApi(connection).me().catch(later);
  if (waiting === asked) waiting = null;
  return { connection, me };
}
