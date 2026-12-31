import { type AgentToolDefinition, defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { TICKET_LABEL } from "../shared/contracts";
import { ticketApi } from "./api";
import { requireConnection } from "./connection";
import { localFiles } from "./files";
import { whereabouts } from "./git";
import { PLACES, describe } from "./prompt";
import { ownLabels } from "./owned";
import { SUBMITTED, outdated, ticketOf } from "./sessions";

/** The server sees the user's token; the line tells readers that an agent wrote it, and where its work is. */
export const signed = (text: string, provider: string, where?: string | null): string => `${text}\n\n\`${["agent", provider, where].filter(Boolean).join(" · ")}\``;

/**
 * The tools of an agent that works on a ticket. They reach that ticket alone, and cannot accept,
 * reject, assign or write to people outside: the server cannot tell an agent from the person whose
 * token it uses, so what is not offered here is what keeps those to people.
 */
export function ticketTools(ticket: string | undefined): AgentToolDefinition[] {
  // Asked again at every call: since the session opened with `ticket`, the user may have connected to another server,
  // taken the ticket away or given it another. A turn that began on one does not go on with the next.
  const own = async (agentId: string) => {
    const connection = await requireConnection();
    const labels = (await ownLabels(agentId)) ?? {};
    const id = ticketOf(labels, connection.url);
    if (id === null || labels[TICKET_LABEL] !== ticket) throw new Error("This session no longer has the ticket it was opened with, or its ticket server is no longer connected.");
    return { api: ticketApi(connection), id, labels };
  };
  // To write, the ticket must still be the user's and in work: after a handover it is the colleague's,
  // and the server would let an admin's old session through.
  const inWork = async (agentId: string) => {
    const { api, id, labels } = await own(agentId);
    const [ticket, me] = await Promise.all([api.ticket(id), api.me()]);
    if (ticket.assignee?.id !== me.id || ticket.status !== "working") {
      throw new Error(`Ticket #${id} is no longer being worked on by this user (status ${ticket.status}). Stop working on it and tell the user.`);
    }
    // The same user may have started another session on the new text; what this one made is not that.
    if (outdated(labels, ticket)) {
      throw new Error(`The client has agreed to another text for ticket #${id} since this session was started. Stop working on it and tell the user, who starts a new session for the new text.`);
    }
    return { api, id };
  };
  return [
    defineAgentTool({
      name: "ticket_read",
      description: "Read the ticket this session works on, with its current status, history and files.",
      input: z.object({}),
      async execute(_input, { agent }) {
        const { api, id } = await own(agent.id);
        const ticket = await api.ticket(id);
        if (ticket.status === "triage") throw new Error(`Something was added to ticket #${id} from outside the team, and the user has to read it first. Stop, and tell them to look at the ticket and mark it ready.`);
        return { text: describe(ticket, await localFiles(api, ticket)) };
      },
    }),
    defineAgentTool({
      name: "ticket_comment",
      description: `Add an internal note to the ticket this session works on, such as a finding or a decision the team should know. The people who reported it do not see it. ${PLACES}`,
      input: z.object({ body: z.string().min(1).max(20_000).describe("The note, in Markdown") }),
      async execute({ body }, { agent }) {
        const { api, id } = await inWork(agent.id);
        await api.comment(id, signed(body, agent.provider));
        return { text: "Added." };
      },
    }),
    defineAgentTool({
      name: "ticket_submit",
      description: `Hand the finished work on this session's ticket to a person for review. Call it once the work is done and checked. The branch and commit are added for you. ${PLACES}`,
      input: z.object({
        summary: z.string().min(1).max(20_000).describe("What was done and why, in Markdown"),
        verification: z.string().min(1).max(20_000).describe("How it was checked and with what result. Say what was not checked."),
      }),
      async execute({ summary, verification }, { agent, paseo }) {
        const { api, id } = await inWork(agent.id);
        await api.move(id, "review", signed(`${summary}\n\n${verification}`, agent.provider, await whereabouts(agent.cwd)));
        // Only tells sessions apart: the ticket is submitted by now, with or without it.
        await paseo.agents.ref(agent.id).setMetadata({ [SUBMITTED]: new Date().toISOString() }).catch(() => undefined);
        return { text: `Ticket #${id} now waits for a person to review it.` };
      },
    }),
  ];
}
