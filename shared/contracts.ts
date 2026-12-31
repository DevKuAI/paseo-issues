import { defineRpc, defineSettings, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const STATUSES = ["triage", "ready", "working", "needs_info", "review", "accepted", "done", "rejected"] as const;
export type Status = (typeof STATUSES)[number];
/** Tickets that are over. They may still be opened again. */
export const CLOSED = ["done", "rejected"] as const satisfies readonly Status[];
/** Tickets that still need something done. */
export const OPEN: readonly Status[] = ["triage", "ready", "working", "needs_info", "review", "accepted"];

export const TYPES = ["bug", "data", "feature", "question", "other"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

/** Codes the client has words for. Any other error message is shown as it came. */
export const ERROR_CODES = ["not_connected", "bad_url", "bad_token", "service_token", "token_needed", "too_old", "no_files", "login_expired", "not_a_plan", "unreachable", "not_a_ticket_server", "no_local_project", "already_starting", "not_startable", "other_server", "no_model", "no_base_branch", "base_diverged", "no_work_branch", "already_linked", "old_paseo", "no_session", "no_picture", "outdated_session", "agent_busy", "work_changed", "not_on_base", "base_dirty", "merge_conflict", "not_in_review", "push_running", "unread", "changed_since"] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** The label of an agent that works on a ticket: "<server address>#<ticket id>". */
export const TICKET_LABEL = "paseo-issues.ticket";
/** The label with a mark of the text it was started on, see `textMark`. */
export const TEXT_LABEL = "paseo-issues.text";
/** On a session that was there before it was given its ticket. */
export const LINKED_LABEL = "paseo-issues.linked";

/** The key of a ticket project's folder in the settings: two servers may each have a project "shop". */
export const pathKey = (server: string, project: string): string => `${server}#${project}`;

/** A ticket, with the address of the server the app read it from. The daemon refuses it once another is connected. */
const which = z.object({ server: z.string(), id: z.number() });

export const person = z.object({ id: z.number(), name: z.string() });
export type Person = z.infer<typeof person>;

/** Whose product a project is. */
export const CATEGORIES = ["client", "own"] as const;
export type Category = (typeof CATEGORIES)[number];

export const project = z.object({
  id: z.number(),
  key: z.string(),
  name: z.string(),
  repo_url: z.string().nullable(),
  default_branch: z.string(),
  category: z.enum(CATEGORIES),
  /** Whether a new feature waits for the client to agree to it. */
  needs_confirmation: z.boolean().default(false),
});
export type Project = z.infer<typeof project>;

/** How many files go with one ticket, comment or move, and how big each may be: the server's limits. */
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** A file that came with a ticket. Its name and its content are someone else's words. */
export const file = z.object({ id: z.number(), name: z.string(), type: z.string(), size: z.number() });
export type TicketFile = z.infer<typeof file>;
/** A server from before there were files says nothing of them. */
const files = z.array(file).default([]);
/** Uploads that go with what is sent. */
const fileIds = z.array(z.number()).max(MAX_FILES).default([]);

const event = z.object({
  id: z.number(),
  kind: z.string(),
  user: person.nullable(),
  old: z.string().nullable(),
  new: z.string().nullable(),
  body: z.string().nullable(),
  files,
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
  /** Whether a system submitted it, and so hears what is public. */
  from_service: z.boolean().default(true),
  /** Where the work so far was pushed, when the ticket was handed over with some. */
  branch: z.string().nullable(),
  external_id: z.string().nullable(),
  external_url: z.string().nullable(),
  submitter: z.string().nullable(),
  /** What the submitter will read once the ticket is done; empty again after it was sent. An older server does not know of it. */
  outcome: z.string().nullable().optional(),
  /** The client agreed to the title and content as they are. */
  confirmation: z.object({ by: z.string(), at: z.string(), version: z.number(), evidence: z.string().nullable() }).nullable().default(null),
  /** Minutes in work up to now, null before anyone started. */
  worked_minutes: z.number().nullable().default(null),
  closed_at: z.string().nullable().default(null),
  /** When the system that submitted it did without it: work under way goes on until a person ends it. */
  withdrawn_at: z.string().nullable().default(null),
  created_at: z.string(),
  updated_at: z.string(),
  /** Those it was submitted with; what came later is in the events. */
  files,
  events: z.array(event).optional(),
});
export type Ticket = z.infer<typeof ticket>;

/** A feature not begun that the client has not agreed to, in a project that asks for it: the server lets nobody start on it. */
export const unconfirmed = ({ type, status, project, confirmation }: Pick<Ticket, "type" | "status" | "project" | "confirmation">): boolean =>
  type === "feature" && project.needs_confirmation && !confirmation && ["triage", "ready", "needs_info"].includes(status);

/** A text regardless of how its lines end, as the server compares them. */
export const plain = (text: string): string => text.replace(/\r\n?/g, "\n").trim();

/** Who agreed for the client, when, and where that can be checked. */
const confirmed = z.object({ by: z.string().min(1).max(255), at: z.string(), evidence: z.string().min(1).max(2000) });
export type Confirmed = z.infer<typeof confirmed>;

export const me = z.object({ id: z.number(), name: z.string(), role: z.string() });
export type Me = z.infer<typeof me>;

export const getConnection = defineRpc({
  name: "connection.get",
  input: z.object({}),
  /** The token stays on the daemon: the app only learns that there is one. */
  output: z.object({ url: z.string(), hasToken: z.boolean(), me: me.nullable(), error: z.string().nullable(), /** An address that was left on this host, to start from. */ suggestedUrl: z.string().nullable() }),
});

export const saveConnection = defineRpc({
  name: "connection.save",
  /** Without a token the saved one is kept, as long as the server stays the same. */
  input: z.object({ url: z.string(), token: z.string().optional() }),
  output: z.object({ me }),
});

/** Asks the server to let this computer in: the user types the code into the page, where they are signed in. */
export const beginLogin = defineRpc({ name: "login.begin", input: z.object({ url: z.string() }), output: z.object({ code: z.string(), page: z.string() }) });
/** Null until they did. */
export const pollLogin = defineRpc({ name: "login.poll", input: z.object({}), output: z.object({ me: me.nullable() }) });

export const listTickets = defineRpc({
  name: "tickets.list",
  /** All open ones, or with `closed` the last that ended that way. */
  input: z.object({ closed: z.enum(CLOSED).nullable() }),
  /** What the user may see, the last changed first. */
  output: z.object({ server: z.string(), me, tickets: z.array(ticket), truncated: z.boolean() }),
});

/**
 * Whether the work on a ticket is the user's: they were the last to start on it. Only its assignee starts
 * on a ticket, so once someone else did, what the user's sessions left is from before, whoever has the
 * ticket now.
 */
export const isWorkOf = (ticket: Pick<Ticket, "events">, user: Pick<Me, "id">): boolean =>
  ticket.events?.findLast(({ kind, old, new: to }) => kind === "status" && old === "ready" && to === "working")?.user?.id === user.id;

/** Whose tickets to show: the user's, those that nobody has and someone should take, or all the user may see. */
export const SCOPES = ["mine", "free", "all"] as const;
export type Scope = (typeof SCOPES)[number];
export const inScope = (ticket: Pick<Ticket, "assignee" | "status">, scope: Scope, user: Pick<Me, "id">): boolean =>
  scope === "all" || (scope === "mine" ? ticket.assignee?.id === user.id : !ticket.assignee && (ticket.status === "triage" || ticket.status === "ready"));

export const countTickets = defineRpc({
  name: "tickets.count",
  input: z.object({}),
  /** Tickets free to take, and the user's open ones by status; null while the plugin is not connected. */
  output: z.object({ counts: z.object({ free: z.number(), mine: z.record(z.string(), z.number()) }).nullable() }),
});

/** Says that something changed, and not what: whoever shows tickets reads them again. */
export const watchTickets = defineSubscription({ name: "tickets.watch", input: z.object({}), event: z.object({}) });

const work = z.object({
  path: z.string(),
  branch: z.string(),
  head: z.string(),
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

/** Gives a session that is there already a ticket, and takes it away again. */
export const linkSession = defineRpc({ name: "sessions.link", input: which.extend({ agentId: z.string() }), output: z.object({}) });
export const unlinkSession = defineRpc({ name: "sessions.unlink", input: z.object({ agentId: z.string() }), output: z.object({}) });

const inSession = which.extend({ agentId: z.string() });
/** Has a session of the ticket write what to answer on it, reads what it wrote, and is done with that. */
export const writeReply = defineRpc({ name: "reply.write", input: inSession, output: z.object({}) });
export const getReply = defineRpc({ name: "reply.get", input: inSession, output: z.object({ draft: draft.nullable() }) });
export const dropReply = defineRpc({ name: "reply.drop", input: inSession, output: z.object({}) });

export const writeHandover = defineRpc({ name: "handover.write", input: which, output: z.object({}) });

export const assignTicket = defineRpc({
  name: "tickets.assign",
  /** `push` is the branch, and its commit, that the user agreed to push to origin; null hands the ticket over without work. */
  input: which.extend({ userId: z.number().nullable(), note: z.string(), push: z.object({ branch: z.string(), head: z.string() }).nullable() }),
  output: z.object({}),
});

const push = z.object({ state: z.enum(["running", "failed"]), text: z.string() });
export type Push = z.infer<typeof push>;

const commit = z.object({ id: z.string(), subject: z.string() });

const result = z.object({
  branch: z.string(),
  head: z.string(),
  /** The project's branch, as it is on this host. */
  base: z.string(),
  baseHead: z.string(),
  /** Whether the project's branch has all of the ticket's commits. */
  merged: z.boolean(),
  commits: z.array(commit),
  /** Counts are null for binary files. */
  files: z.array(z.object({ path: z.string(), added: z.number().nullable(), removed: z.number().nullable() })),
  /** Files changed since the last commit: they are not merged. */
  uncommitted: z.array(z.string()),
  /** Whether it has a folder of its own, which can go once the work is merged. */
  worktree: z.boolean(),
  /** Commits of the project's branch that origin does not have, as far as known; null without such a branch there. */
  unpushed: z.array(commit).nullable(),
  push: push.nullable(),
});
export type Result = z.infer<typeof result>;

export const getWork = defineRpc({ name: "work.get", input: which, output: z.object({ work: result.nullable() }) });

/** What the user saw: when it is something else by now, they are asked to look again. */
const agreed = which.extend({ branch: z.string(), head: z.string(), base: z.string() });
export type Agreed = Pick<z.infer<typeof agreed>, "branch" | "head" | "base">;

export const mergeWork = defineRpc({ name: "work.merge", input: agreed.extend({ /** What the user had read of the ticket, when the merge goes with accepting it. */ seen: z.number().optional() }), output: z.object({}) });
export const pushWork = defineRpc({ name: "work.push", input: agreed.extend({ baseHead: z.string() }), output: z.object({}) });
export const archiveWork = defineRpc({ name: "work.archive", input: agreed, output: z.object({}) });

export const carryOnTicket = defineRpc({ name: "work.resume", input: which, output: z.object({ agentId: z.string() }) });

export const createTicket = defineRpc({
  name: "tickets.create",
  input: z.object({
    server: z.string(),
    /** The project's key. */
    project: z.string(),
    type: z.enum(TYPES),
    priority: z.enum(PRIORITIES),
    title: z.string().min(1).max(255),
    content: z.string().min(1).max(50_000),
    confirmation: confirmed.nullable(),
    /** What a session knows beyond the content, for whoever carries on: an internal comment, since the content is what a client may have agreed to. */
    context: z.string().max(50_000),
    files: fileIds,
    /** The session the text came from, whose draft is then done with. */
    agentId: z.string().nullable(),
  }),
  /** Whether the context went along: without it the ticket is there all the same. */
  output: z.object({ id: z.number(), contextAdded: z.boolean() }),
});

export const writeDraft = defineRpc({ name: "draft.write", input: z.object({ server: z.string(), agentId: z.string(), /** Its name, for the agent. */ language: z.string().max(50) }), output: z.object({}) });

const newTicketDraft = z.object({ state: draft.shape.state.nullable(), title: z.string(), content: z.string(), context: z.string(), type: z.enum(TYPES).nullable(), project: z.string().nullable(), /** When it was written: another time is another text. */ at: z.number(), /** Whether the user has said more to the session since. */ outdated: z.boolean() });
export type NewTicketDraft = z.infer<typeof newTicketDraft>;
export const getDraft = defineRpc({ name: "draft.get", input: z.object({ server: z.string(), agentId: z.string() }), output: newTicketDraft });
/** The user does not want what the session wrote, or still writes. */
export const dropDraft = defineRpc({ name: "draft.drop", input: z.object({ server: z.string(), agentId: z.string() }), output: z.object({}) });

/** The ticket that was made of a session last, in its metadata. Agents can write there: it only tells the user of it. */
export const MADE = "paseo-issues.made";
export const made = z.object({ server: z.string(), id: z.number(), title: z.string() });
export type Made = z.infer<typeof made>;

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
  input: which.extend({ status: z.enum(STATUSES), note: z.string(), public: z.boolean(), files: fileIds, /** The session it is done from. */ agentId: z.string().optional(), /** What the user had read, see `lastRead`. */ seen: z.number().optional(), /** For the submitter, once the ticket is done. */ outcome: z.string().optional() }),
  output: z.object({}),
});

/** Takes a ready ticket to work on it without an agent. */
export const takeTicket = defineRpc({ name: "tickets.take", input: which, output: z.object({}) });

/** Closes an accepted ticket that is live now, as the list showed it: `updatedAt` is from there. */
export const releaseTicket = defineRpc({ name: "tickets.release", input: which.extend({ updatedAt: z.string(), outcome: z.string().optional() }), output: z.object({}) });

/** Whether someone outside will read what became of the ticket: nobody does of our own. */
export const reports = ({ from_service, outcome }: Pick<Ticket, "from_service" | "outcome">): boolean => from_service && outcome !== undefined;

/** The last line of a ticket's history as it is on the screen: what comes after it has not been read. */
export const lastRead = (ticket: Pick<Ticket, "events">): number => ticket.events?.at(-1)?.id ?? 0;

/** Changes what kind of ticket it is and how urgent; what is left out stays. */
export const sortTicket = defineRpc({ name: "tickets.sort", input: which.extend({ type: z.enum(TYPES).optional(), priority: z.enum(PRIORITIES).optional() }), output: z.object({}) });

export const commentTicket = defineRpc({
  name: "tickets.comment",
  /** Without a text there are files. */
  input: which.extend({ body: z.string(), public: z.boolean(), files: fileIds }),
  output: z.object({}),
});

/** Bytes travel as base64: an image is shown from it on every platform. */
const bytes = z.string();
/** Sends a file to the ticket server, for the user alone until something is submitted with it. */
export const uploadFile = defineRpc({ name: "files.upload", input: z.object({ server: z.string(), name: z.string().min(1), data: bytes.max(Math.ceil(MAX_FILE_BYTES / 3) * 4) }), output: file });
export const readFile = defineRpc({ name: "files.read", input: which, output: z.object({ data: bytes }) });

/** The pictures that the user sent to a session, the last first, and one of them to the ticket server. */
export const listPictures = defineRpc({ name: "files.pictures", input: z.object({ agentId: z.string() }), output: z.object({ pictures: z.array(z.object({ id: z.string(), size: z.number() })) }) });
export const uploadPicture = defineRpc({ name: "files.picture", input: z.object({ server: z.string(), agentId: z.string(), id: z.string() }), output: file });

const choice = z.object({ id: z.string(), label: z.string(), notes: z.string().nullable() });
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
    /** For a ticket still to be sorted out: that the user has read it, up to this line of its history. */
    read: z.number().nullable(),
  }),
  output: z.object({ agentId: z.string() }),
});

export const confirmTicket = defineRpc({
  name: "tickets.confirm",
  /** The text replaces the ticket's when it is another. The version is the one after what the user saw. */
  input: which.extend({ version: z.number(), confirmation: confirmed, title: z.string().min(1).max(255), content: z.string().min(1).max(50_000) }),
  output: z.object({}),
});

export const listProjects = defineRpc({
  name: "projects.list",
  input: z.object({}),
  output: z.object({
    server: z.string(),
    projects: z.array(project.extend({ matchedPath: z.string().nullable() })),
    /** Projects of this host, to pick from when none matched. */
    local: z.array(z.object({ name: z.string(), path: z.string() })),
  }),
});

/** How a project is set up on the ticket server: all that may be changed from here. */
const projectSettings = z.object({ name: z.string(), repo_url: z.string(), default_branch: z.string(), category: z.enum(CATEGORIES), needs_confirmation: z.boolean(), member_ids: z.array(z.number()) });
export type ProjectSettings = z.infer<typeof projectSettings>;

/**
 * What to change of a project: `set` has nothing but that, so that the user sees all of what is sent. `seen`
 * is what the project was when the change was made up, null for one to add, of which `set` has everything.
 */
const planned = z.object({ key: z.string(), seen: projectSettings.nullable(), set: projectSettings.partial() });
export type Planned = z.infer<typeof planned>;

/** How many folders or projects go into one request. */
export const BATCH = 50;

/** A project of this host with a Git address, and the ticket project it belongs to, if any. */
const checkout = z.object({ name: z.string(), path: z.string(), repoUrl: z.string(), key: z.string().nullable() });
export type Checkout = z.infer<typeof checkout>;

export const readSetup = defineRpc({
  name: "setup.read",
  input: z.object({}),
  output: z.object({
    server: z.string(),
    /** Whether the user may change projects. */
    admin: z.boolean(),
    projects: z.array(z.object({ key: z.string(), name: z.string(), repoUrl: z.string().nullable(), path: z.string().nullable() })),
    checkouts: z.array(checkout),
  }),
});

/** Has a session, the given one or a new one, say what to change. It changes nothing itself. Each time makes a plan of its own. */
export const askForPlan = defineRpc({
  name: "setup.ask",
  input: z.object({ server: z.string(), agentId: z.string().nullable(), choiceId: z.string().nullable(), paths: z.array(z.string()).max(BATCH), request: z.string().max(5000), language: z.string().max(50) }),
  output: z.object({ plan: z.string() }),
});

const left = z.object({ why: z.enum(["no_project", "is_project", "key_taken", "no_person"]), about: z.string() });
export type Left = z.infer<typeof left>;

export const getPlan = defineRpc({
  name: "setup.plan",
  input: z.object({ server: z.string(), plan: z.string() }),
  /** With the projects and people as they are now. `notes` is what the session has to say about it, such as what it could not find out. `left` is what of it could not be taken over. */
  output: z.object({ state: z.enum(["writing", "written", "failed"]).nullable(), changes: z.array(planned), notes: z.string(), left: z.array(left), /** `active` ones may be put in a project, others are in one still. */ people: z.array(person.extend({ active: z.boolean() })), agentId: z.string().nullable() }),
});

export const applyPlan = defineRpc({ name: "setup.apply", input: z.object({ server: z.string(), key: z.string(), seen: projectSettings.nullable(), project: projectSettings }), output: z.object({}) });

/** Has a new session fetch projects of the ticket server that are not on this host. */
export const fetchProjects = defineRpc({ name: "setup.fetch", input: z.object({ server: z.string(), choiceId: z.string(), keys: z.array(z.string()).min(1).max(BATCH), language: z.string().max(50) }), output: z.object({ agentId: z.string() }) });

export const preferences = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Put before the first message of a session, for hosts whose rules look at how it starts. */
    promptPrefix: z.string().default(""),
    startInWorktree: z.boolean().default(true),
    /** Show the counts by status in the sidebar, not only one row. */
    sidebarOverview: z.boolean().default(true),
    /** By `pathKey`: a folder on this host, for projects that the Git address does not find. */
    projectPaths: z.record(z.string(), z.string()).default({}),
    /** The choice used last, offered first the next time. */
    lastChoice: z.string().default(""),
  }),
});
export type Preferences = z.infer<(typeof preferences)["schema"]>;
