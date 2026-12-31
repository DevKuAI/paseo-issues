import { z } from "zod";
import { CATEGORIES, type Confirmed, type ErrorCode, type Me, type Person, type Project, type ProjectSettings, type Status, type Ticket, type TicketFile, file, me, person, project, ticket } from "../shared/contracts";
import { changed } from "./changes";
import { type Connection, fail } from "./connection";

const TIMEOUT_MS = 15_000;
/** For a file of 10 MB on a slow line. The app gives up on the daemon after 60 seconds. */
const FILE_TIMEOUT_MS = 50_000;
const MAX_PAGES = 5;

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The server answered, and said no. */
export class Refusal extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** For what a server of an older version does not have. */
const lacks = (code: ErrorCode, status = 404) => (error: unknown): never => {
  if (error instanceof Refusal && error.status === status) fail(code);
  throw error;
};
export const tooOld = lacks("too_old");

const withFiles = (files: readonly number[]) => (files.length ? { files } : {});

/** What the ticket server's API offers a person. Its refusals come through in the server's words. */
export function ticketApi({ url, token }: Connection) {
  /** Sends a request, and answers with what `read` takes from a good answer. */
  async function request<Value>(path: string, body: unknown, read: (response: Response) => Promise<Value>, timeout = TIMEOUT_MS): Promise<Value> {
    const address = `${url}/api/v1${path}`;
    const form = body instanceof FormData;
    let response: Response;
    let value: Value | undefined;
    let refused = "";
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    try {
      response = await fetch(address, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), Accept: "application/json", ...(body === undefined || form ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : form ? body : JSON.stringify(body),
        redirect: "error",
        signal: abort.signal,
      });
      if (response.ok) value = await read(response);
      else refused = await response.text();
    } catch {
      return fail("unreachable");
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 401) fail("bad_token");
    if (!response.ok) {
      const message = z.object({ message: z.string().min(1) }).safeParse(parse(refused));
      throw new Refusal(message.success ? message.data.message : `HTTP ${response.status}`, response.status);
    }
    return value as Value;
  }

  async function call<Schema extends z.ZodType>(schema: Schema, path: string, body?: unknown): Promise<z.output<Schema>> {
    const data = await request(path, body, async (response) => parse(await response.text()));
    if (body !== undefined && token) changed();
    const parsed = schema.safeParse(data);
    return parsed.success ? parsed.data : fail("not_a_ticket_server");
  }

  const setup = z.object({ key: z.string(), name: z.string(), repo_url: z.string(), default_branch: z.string(), category: z.enum(CATEGORIES), needs_confirmation: z.boolean(), active: z.boolean(), members: z.array(person) });

  const page = z.object({ data: z.array(ticket), next_cursor: z.string().nullable() });

  return {
    url,
    /** Without a token yet: a computer asks to be let in, and later for the token. */
    askDevice: (name: string) => call(z.object({ secret: z.string(), code: z.string(), path: z.string() }), "/devices", { name }),
    deviceToken: async (secret: string): Promise<string | null> => (await call(z.object({ token: z.string().nullable() }), "/devices/token", { secret })).token,
    setup: () => call(z.object({ projects: z.array(setup), people: z.array(person) }), "/setup").catch(tooOld),
    createProject: (key: string, project: ProjectSettings) => call(setup, "/projects", { key, project }),
    updateProject: (key: string, seen: ProjectSettings, project: ProjectSettings) => call(setup, `/projects/${key}`, { seen, project }),
    me: (): Promise<Me> => call(me, "/me"),
    projects: async (): Promise<Project[]> => (await call(z.object({ data: z.array(project) }), "/projects")).data,
    members: async (projectId: number): Promise<Person[]> => {
      const { data } = await call(z.object({ data: z.array(z.object({ id: z.number(), members: z.array(z.object({ id: z.number(), name: z.string() })).default([]) })) }), "/projects");
      return data.find(({ id }) => id === projectId)?.members ?? [];
    },
    ticket: (id: number): Promise<Ticket> => call(ticket, `/tickets/${id}`),
    move: (id: number, status: Status, note = "", isPublic = false, files: readonly number[] = [], more: { seen?: number; outcome?: string } = {}): Promise<Ticket> =>
      call(ticket, `/tickets/${id}/status`, { status, note, public: isPublic, ...withFiles(files), ...more }),
    /** An older server has the path, and only reads there. */
    sort: (id: number, set: { type?: string; priority?: string }): Promise<Ticket> => call(ticket, `/tickets/${id}`, set).catch(lacks("too_old", 405)),
    create: (input: { project: string; type: string; priority: string; title: string; content: string; confirmation: Confirmed | null; files: readonly number[] }): Promise<Ticket> => {
      const { files, ...rest } = input;
      return call(ticket, "/tickets", { ...rest, ...withFiles(files) });
    },
    confirm: (id: number, version: number, confirmation: Confirmed, title: string, content: string): Promise<Ticket> =>
      call(ticket, `/tickets/${id}/confirmation`, { confirmation: { ...confirmation, version }, title, content }),
    /** `userId` null gives the ticket back; a branch says where the work so far is. */
    assign: (id: number, userId: number | null, note: string, branch: string | null): Promise<Ticket> =>
      call(ticket, `/tickets/${id}/assignee`, { user_id: userId, note, ...(branch ? { branch } : {}) }),
    comment: (id: number, body: string, isPublic = false, files: readonly number[] = []): Promise<Ticket> => call(ticket, `/tickets/${id}/comments`, { body, public: isPublic, ...withFiles(files) }),
    upload: async (name: string, bytes: Uint8Array<ArrayBuffer>): Promise<TicketFile> => {
      const form = new FormData();
      // Its types here are those of React Native, which knows no File.
      form.append("file", new File([bytes], name) as never);
      const parsed = file.safeParse(await request("/files", form, async (response) => parse(await response.text()), FILE_TIMEOUT_MS).catch(lacks("no_files")));
      return parsed.success ? parsed.data : fail("not_a_ticket_server");
    },
    file: (id: number): Promise<Buffer> => request(`/files/${id}`, undefined, async (response) => Buffer.from(await response.arrayBuffer()), FILE_TIMEOUT_MS),
    /** The tickets that match, the last changed first, up to a few hundred: the server hands them out in pages. */
    async tickets(filter: { status: readonly Status[]; assignee?: "me" }): Promise<{ tickets: Ticket[]; truncated: boolean }> {
      const query = new URLSearchParams({ status: filter.status.join(","), per_page: "100", order: "desc" });
      if (filter.assignee) query.set("assignee", filter.assignee);
      const tickets: Ticket[] = [];
      for (let n = 0; n < MAX_PAGES; n++) {
        const { data, next_cursor } = await call(page, `/tickets?${query}`);
        tickets.push(...data);
        if (!next_cursor) return { tickets, truncated: false };
        query.set("cursor", next_cursor);
      }
      return { tickets, truncated: true };
    },
  };
}
export type TicketApi = ReturnType<typeof ticketApi>;
