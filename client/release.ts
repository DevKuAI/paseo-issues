import type { Project, Ticket } from "../shared/contracts";

export function byProject(tickets: readonly Ticket[]): { project: Project; tickets: Ticket[] }[] {
  const groups = new Map<number, { project: Project; tickets: Ticket[] }>();
  for (const ticket of tickets) {
    const group = groups.get(ticket.project.id) ?? { project: ticket.project, tickets: [] };
    group.tickets.push(ticket);
    groups.set(ticket.project.id, group);
  }
  return [...groups.values()];
}

/** `of` is the text that `text` was made of: it does not hide the next one. */
export type Kept = Record<number, { on?: boolean; text?: string; of?: string }>;
export const textOf = (kept: Kept[number] | undefined, outcome: string): string => (kept?.of === outcome ? (kept.text ?? outcome) : outcome);
export const without = (kept: Kept, tickets: readonly Pick<Ticket, "id">[]): Kept => Object.fromEntries(Object.entries(kept).filter(([id]) => !tickets.some((ticket) => ticket.id === Number(id))));

/** Closes them one after another. One that fails does not hold up the others; answers what went wrong, by ticket. */
export async function release(tickets: readonly Ticket[], close: (ticket: Ticket) => Promise<unknown>): Promise<Record<number, unknown>> {
  const errors: Record<number, unknown> = {};
  for (const ticket of tickets) {
    try {
      await close(ticket);
    } catch (error) {
      errors[ticket.id] = error;
    }
  }
  return errors;
}
