import type { Ticket, TicketEvent } from "../shared/contracts";

export const ticket = (change: Partial<Ticket>): Ticket => ({
  id: 12,
  project: { id: 1, key: "shop", name: "Shop", repo_url: "https://github.com/acme/shop.git", default_branch: "main", category: "client", needs_confirmation: false },
  type: "bug",
  title: "Export times out",
  content: "Exporting 90 days of orders times out.",
  priority: "normal",
  status: "ready",
  assignee: null,
  creator: { id: 3, name: "Store" },
  from_service: true,
  branch: null,
  external_id: null,
  external_url: null,
  submitter: null,
  outcome: null,
  confirmation: null,
  worked_minutes: null,
  closed_at: null,
  withdrawn_at: null,
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
  files: [],
  events: [],
  ...change,
});

/** That someone started on a ticket. */
export const started = (by: { id: number; name: string }, id = 1): TicketEvent => ({ id, kind: "status", user: by, old: "ready", new: "working", body: null, files: [], public: false, created_at: "2026-12-29T00:00:00Z" });
