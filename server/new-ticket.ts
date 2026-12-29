import type { NewTicketDraft } from "../shared/contracts";
import { ticketApi } from "./api";
import { ask, draftOf, forget } from "./ask";
import { type Connection, fail } from "./connection";
import { originOf } from "./git";
import { remoteKey } from "./projects";
import type { Paseo } from "./sessions";

const request = (language: string) => [
  "Turn what this conversation found into a ticket for the team, whose reader has not seen the conversation.",
  "First line: the title alone, at most 100 characters, without markup. Then an empty line, then the content in Markdown: what is wrong or wanted, what is known about it with the evidence, how to tell that it is done, and the files that matter.",
  "Be brief: a reader should take it in within a minute. Say what you are not sure of. Leave out passwords, tokens and personal data.",
  `Do not change any files. Answer with the ticket alone, in ${language}.`,
].join("\n");

/** A draft is for the server it was asked for: with another connected, it is not offered there. */
const keyOf = ({ url }: Connection, agentId: string) => `new ticket for ${url} from ${agentId}`;

async function sessionOf(paseo: Paseo, agentId: string) {
  const agent = paseo.agents.ref(agentId);
  if (!(await agent.refresh().catch(() => null))) return fail("no_session");
  return { agentId, status: agent.status, cwd: agent.cwd };
}

export async function draftFrom(paseo: Paseo, connection: Connection, agentId: string, language: string): Promise<void> {
  ask(paseo, await sessionOf(paseo, agentId), keyOf(connection, agentId), request(language));
}

/** What the session wrote so far, and the project that its folder is a checkout of. */
export async function readDraft(paseo: Paseo, connection: Connection, agentId: string): Promise<NewTicketDraft> {
  const draft = draftOf(keyOf(connection, agentId));
  if (!draft) return { state: null, title: "", content: "", project: null };
  const [first = "", ...rest] = draft.text.trim().split("\n");
  return {
    state: draft.state,
    title: first.replace(/^#+\s*|\*\*/gu, "").trim().slice(0, 255),
    content: rest.join("\n").trim(),
    project: draft.state === "written" ? await projectOf(paseo, connection, agentId) : null,
  };
}

async function projectOf(paseo: Paseo, connection: Connection, agentId: string): Promise<string | null> {
  const { cwd } = await sessionOf(paseo, agentId);
  const origin = cwd && (await originOf(cwd));
  const key = origin && remoteKey(origin);
  return (key && (await ticketApi(connection).projects()).find(({ repo_url }) => repo_url && remoteKey(repo_url) === key)?.key) || null;
}

export const forgetDraft = (connection: Connection, agentId: string): void => forget(keyOf(connection, agentId));
