/**
 * How what the plugin asks sessions for begins. The chat knows them by it, and shows a line instead of a
 * page of instructions to an agent.
 */
export const REQUESTS = {
  ticket: "Turn what this conversation found into a ticket for the team, whose reader has not seen the conversation.",
  reply: "The user wants to answer on the ticket of this session.",
  handover: "This ticket goes to a colleague, who will carry on without having seen this session.",
  setup: "You help to set projects up on a team's ticket server.",
} as const;
export type RequestKind = keyof typeof REQUESTS;

export const requestIn = (message: string): RequestKind | null => (Object.keys(REQUESTS) as RequestKind[]).find((kind) => message.trimStart().startsWith(REQUESTS[kind])) ?? null;
