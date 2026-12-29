import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const STATUSES = ["triage", "ready", "working", "needs_info", "review", "done", "rejected"] as const;
export type Status = (typeof STATUSES)[number];

/** Codes the client has words for. Any other error message is shown as it came. */
export const ERROR_CODES = ["not_connected", "bad_url", "bad_token", "service_token", "token_needed", "unreachable", "not_a_ticket_server", "no_local_project", "already_starting", "not_startable", "other_server", "no_model", "no_base_branch", "base_diverged", "no_work_branch", "no_session", "agent_busy", "work_changed"] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** The label of an agent that works on a ticket: "<server address>#<ticket id>". */
export const TICKET_LABEL = "paseo-issues.ticket";

/** The key of a ticket project's folder in the settings: two servers may each have a project "shop". */
export const pathKey = (server: string, project: string): string => `${server}#${project}`;

/** A ticket, with the address of the server the app read it from. The daemon refuses it once another is connected. */
const which = z.object({ server: z.string(), id: z.number() });

const person = z.object({ id: z.number(), name: z.string() });
export type Person = z.infer<typeof person>;

export const project = z.object({
  id: z.number(),
  key: z.string(),
  name: z.string(),
  repo_url: z.string().nullable(),
  default_branch: z.string(),
});
export type Project = z.infer<typeof project>;

const event = z.object({
  id: z.number(),
  kind: z.string(),
  user: person.nullable(),
  old: z.string().nullable(),
  new: z.string().nullable(),
  body: z.string().nullable(),
  public: z.boolean(),
  created_at: z.string(),
});
export type TicketEvent = z.infer<typeof event>;

/** A ticket as the server's API shows it. Values it may add later, such as a new type, stay plain strings. */
export const ticket = z.object({
  id: z.number(),
  project,
  type: z.string(),
  title: z.string(),
  content: z.string(),
  priority: z.string(),
  status: z.string(),
  assignee: person.nullable(),
  creator: person.nullable(),
  /** Where the work so far was pushed, when the ticket was handed over with some. */
  branch: z.string().nullable(),
  external_id: z.string().nullable(),
  external_url: z.string().nullable(),
  submitter: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  events: z.array(event).optional(),
});
export type Ticket = z.infer<typeof ticket>;

export const me = z.object({ id: z.number(), name: z.string(), role: z.string() });
export type Me = z.infer<typeof me>;

export const getConnection = defineRpc({
  name: "connection.get",
  input: z.object({}),
  /** The token stays on the daemon: the app only learns that there is one. */
  output: z.object({ url: z.string(), hasToken: z.boolean(), me: me.nullable(), error: z.string().nullable() }),
});

export const saveConnection = defineRpc({
  name: "connection.save",
  /** Without a token the saved one is kept, as long as the server stays the same. */
  input: z.object({ url: z.string(), token: z.string().optional() }),
  output: z.object({ me }),
});

export const listTickets = defineRpc({
  name: "tickets.list",
  input: z.object({ scope: z.enum(["mine", "triage", "open"]) }),
  output: z.object({ server: z.string(), tickets: z.array(ticket), truncated: z.boolean() }),
});
export type Scope = z.infer<(typeof listTickets)["input"]>["scope"];

export const countMine = defineRpc({
  name: "tickets.count",
  input: z.object({}),
  /** null while the plugin is not connected. */
  output: z.object({ count: z.number().nullable() }),
});

const work = z.object({
  path: z.string(),
  branch: z.string(),
  /** Files changed since the last commit: they would not reach a colleague. */
  uncommitted: z.number(),
  pushed: z.boolean(),
});
export type Work = z.infer<typeof work>;

const draft = z.object({ state: z.enum(["writing", "written", "failed"]), text: z.string() });
export type Draft = z.infer<typeof draft>;

export const prepareHandover = defineRpc({
  name: "handover.prepare",
  input: which,
  output: z.object({
    /** Who the ticket may go to. */
    people: z.array(person),
    /** The work on this host that could go with it. */
    work: work.nullable(),
    /** Whether a session is there to write the note, and what it wrote. */
    canWrite: z.boolean(),
    draft: draft.nullable(),
  }),
});

export const writeHandover = defineRpc({ name: "handover.write", input: which, output: z.object({}) });

export const assignTicket = defineRpc({
  name: "tickets.assign",
  /** `push` names the branch the user agreed to push to origin; null hands the ticket over without work. */
  input: which.extend({ userId: z.number().nullable(), note: z.string(), push: z.string().nullable() }),
  output: z.object({}),
});

const session = z.object({ agentId: z.string(), title: z.string().nullable(), status: z.string() });
export type Session = z.infer<typeof session>;

export const getTicket = defineRpc({
  name: "tickets.get",
  input: which,
  /** `sessions` are this host's agents that were started for the ticket, the newest first. */
  output: z.object({ ticket, me, localPath: z.string().nullable(), sessions: z.array(session) }),
});

export const moveTicket = defineRpc({
  name: "tickets.move",
  input: which.extend({ status: z.enum(STATUSES), note: z.string(), public: z.boolean() }),
  output: z.object({}),
});

export const commentTicket = defineRpc({
  name: "tickets.comment",
  input: which.extend({ body: z.string().min(1), public: z.boolean() }),
  output: z.object({}),
});

const choice = z.object({ id: z.string(), label: z.string() });
export type Choice = z.infer<typeof choice>;

export const listChoices = defineRpc({
  name: "launch.choices",
  input: z.object({}),
  /** The host's agent profiles, then the models of its providers. */
  output: z.object({ profiles: z.array(choice), models: z.array(choice) }),
});

export const startTicket = defineRpc({
  name: "launch.start",
  input: which.extend({
    /** One for each time the user asks: the same one again gets the session it started. */
    requestId: z.string().min(1).max(100),
    choiceId: z.string(),
    worktree: z.boolean(),
    /** Start from the branch the ticket was handed over with, not from the project's. */
    continueWork: z.boolean(),
    instructions: z.string(),
  }),
  output: z.object({ agentId: z.string() }),
});

export const listProjects = defineRpc({
  name: "projects.list",
  input: z.object({}),
  output: z.object({
    projects: z.array(project.extend({ matchedPath: z.string().nullable() })),
    /** Projects of this host, to pick from when none matched. */
    local: z.array(z.object({ name: z.string(), path: z.string() })),
  }),
});

export const preferences = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Put before the first message of a session, for hosts whose rules look at how it starts. */
    promptPrefix: z.string().default(""),
    startInWorktree: z.boolean().default(true),
    /** By `pathKey`: a folder on this host, for projects that the Git address does not find. */
    projectPaths: z.record(z.string(), z.string()).default({}),
    /** The choice used last, offered first the next time. */
    lastChoice: z.string().default(""),
  }),
});
export type Preferences = z.infer<(typeof preferences)["schema"]>;
