import { type Me, type Status, type Ticket } from "../shared/contracts";

export type Action = {
  name: "accept" | "submit" | "approve" | "close" | "done" | "return" | "release" | "reopen" | "needs_info" | "reject" | "end" | "comment";
  /** The status it leads to; a comment leads to none. */
  to?: Status;
  /** "public": needed, and the reporter reads it. "required": needed. */
  note: "optional" | "required" | "public";
  /** It accepts the work, which can be merged along with it. */
  merges?: boolean;
  /** The step that usually comes next. */
  main?: boolean;
};

/**
 * Whether it holds only for the ticket as the user read it. Not when the work is handed in, or asks something:
 * the session may write a note meanwhile.
 */
export const readFirst = ({ name, to }: Action): boolean => to === "ready" || ["approve", "close", "done", "end"].includes(name);

const COMMENT: Action = { name: "comment", note: "required" };
const NEEDS_INFO: Action = { name: "needs_info", to: "needs_info", note: "public" };
const REJECT: Action = { name: "reject", to: "rejected", note: "public" };
const RETURN: Action = { name: "return", to: "working", note: "required" };
const REOPEN: Action = { name: "reopen", to: "ready", note: "optional" };

/** For work under way that the submitting system does without. */
const END: Action = { name: "end", to: "rejected", note: "optional" };

/** The same moves as the server allows; starting work is a button of its own. */
const MOVES: Record<Status, readonly Action[]> = {
  triage: [{ name: "accept", to: "ready", note: "optional", main: true }, NEEDS_INFO, REJECT],
  ready: [NEEDS_INFO, REJECT],
  working: [{ name: "submit", to: "review", note: "optional" }, { name: "release", to: "ready", note: "optional" }, NEEDS_INFO],
  needs_info: [{ name: "accept", to: "ready", note: "optional", main: true }, REJECT],
  review: [{ name: "approve", to: "accepted", note: "optional", merges: true, main: true }, RETURN, { name: "close", to: "done", note: "optional", merges: true }],
  accepted: [{ name: "done", to: "done", note: "optional", main: true }, RETURN],
  done: [REOPEN],
  rejected: [REOPEN],
};

/** Whether the user can have an agent work on it: theirs, or nobody's yet. */
export const canStart = (ticket: Pick<Ticket, "status" | "assignee">, me: Pick<Me, "id">): boolean =>
  ticket.assignee?.id === me.id ? ticket.status === "ready" || ticket.status === "working" : !ticket.assignee && ticket.status === "ready";

/** The same for one still to be sorted out, once the user has read it. */
export const canTake = (ticket: Pick<Ticket, "status" | "assignee">, me: Pick<Me, "id">): boolean => ticket.status === "triage" && (!ticket.assignee || ticket.assignee.id === me.id);

/** What may be done with a ticket besides passing it on, by whoever sees it. */
export const actionsFor = (ticket: Pick<Ticket, "status" | "withdrawn_at">): readonly Action[] => [
  ...(MOVES[ticket.status as Status] ?? []),
  ...(ticket.withdrawn_at && ["working", "review", "accepted"].includes(ticket.status) ? [END] : []),
  COMMENT,
];
