import type { Me, Status, Ticket } from "../shared/contracts";

export type Action = {
  name: "accept" | "submit" | "done" | "return" | "release" | "reopen" | "needs_info" | "reject" | "comment";
  /** The status it leads to; a comment leads to none. */
  to?: Status;
  /** "public": needed, and the reporter reads it. "required": needed. */
  note: "optional" | "required" | "public";
  /** The step that usually comes next. */
  main?: boolean;
};

const COMMENT: Action = { name: "comment", note: "required" };
const NEEDS_INFO: Action = { name: "needs_info", to: "needs_info", note: "public" };
const REJECT: Action = { name: "reject", to: "rejected", note: "public" };
const REOPEN: Action = { name: "reopen", to: "ready", note: "optional" };

/** The same moves as the server allows; starting work is a button of its own. */
const MOVES: Record<Status, readonly Action[]> = {
  triage: [{ name: "accept", to: "ready", note: "optional", main: true }, NEEDS_INFO, REJECT],
  ready: [NEEDS_INFO, REJECT],
  working: [{ name: "submit", to: "review", note: "optional" }, { name: "release", to: "ready", note: "optional" }, NEEDS_INFO],
  needs_info: [{ name: "accept", to: "ready", note: "optional", main: true }, REJECT],
  review: [{ name: "done", to: "done", note: "optional", main: true }, { name: "return", to: "working", note: "optional" }],
  done: [REOPEN],
  rejected: [REOPEN],
};

/** What the user may do with a ticket: anyone may comment, but someone else's is theirs to move. */
export function actionsFor(ticket: Pick<Ticket, "status" | "assignee">, me: Pick<Me, "id" | "role">): readonly Action[] {
  const mayMove = me.role === "admin" || !ticket.assignee || ticket.assignee.id === me.id;
  return [...(mayMove ? (MOVES[ticket.status as Status] ?? []) : []), COMMENT];
}
