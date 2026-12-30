import { MADE, type Made, type NewTicketDraft, type Project, TYPES } from "../shared/contracts";
import { contextHeading, draftText, partsOf } from "../shared/draft";
import { REQUESTS } from "../shared/requests";
import { ticketApi } from "./api";
import { ask, draftOf, forget, writtenAt } from "./ask";
import { type Connection, fail } from "./connection";
import { originOf } from "./git";
import { remoteKey } from "./projects";
import { PLACES } from "./prompt";
import type { Paseo } from "./sessions";

const request = (language: string, projects: readonly Project[], here: string | null) => [
  `${REQUESTS.ticket} Answer in Markdown, in this form, with nothing before or after it:`,
  "",
  "# What is wrong or wanted, in one line of at most 100 characters",
  "",
  "`type` · `project`",
  "",
  "The content: what is wrong or wanted, what is known about it with the evidence, and how to tell that it is done. Brief: a reader should take it in within a minute.",
  "",
  `## ${contextHeading(language)}`,
  "",
  "For whoever carries on, a person or an agent: the conversation in short. What the user asked for and decided, with the reasons. What was looked at, tried and ruled out. The files, commands, errors and numbers that matter, exactly. What is open. Leave out what the content says already, and small talk. At most 800 words.",
  "",
  `The type is one of ${TYPES.join(", ")}: the one that fits, where data is wrong data, feature is something new and question needs an answer only. Keep that line as it is, with the backticks, and the heading "${contextHeading(language)}" word for word: a program reads them. Other headings start at ###.`,
  `The project is the key of one of these: ${JSON.stringify(projects.map(({ key, name }) => ({ key, name })))}`,
  here ? `This session works in "${here}": take that one, unless the conversation is clearly about another.` : "Take the one that the conversation is about, and leave it out of the line when you cannot tell.",
  PLACES,
  "Say what you are not sure of. Leave out passwords, tokens and personal data.",
  `Do not change any files. Write in ${language}.`,
].join("\n");

/** A draft is for the server it was asked for: with another connected, it is not offered there. */
const keyOf = ({ url }: Connection, agentId: string) => `new ticket for ${url} from ${agentId}`;

async function sessionOf(paseo: Paseo, agentId: string) {
  const agent = paseo.agents.ref(agentId);
  if (!(await agent.refresh().catch(() => null))) return fail("no_session");
  return { agentId, status: agent.status, cwd: agent.cwd, heardAt: Date.parse(agent.lastUserMessageAt ?? "") || 0 };
}

export async function draftFrom(paseo: Paseo, connection: Connection, agentId: string, language: string): Promise<void> {
  const [session, projects] = await Promise.all([sessionOf(paseo, agentId), ticketApi(connection).projects()]);
  await ask(paseo, session, keyOf(connection, agentId), request(language, projects, await projectOf(session.cwd, projects)));
}

/** What the session wrote so far. The project is the one it names, else that of its folder. */
export async function readDraft(paseo: Paseo, connection: Connection, agentId: string): Promise<NewTicketDraft> {
  const nothing = { title: "", content: "", context: "", type: null, project: null, at: 0, outdated: false };
  const key = keyOf(connection, agentId);
  const [draft, at] = [draftOf(key), writtenAt(key)];
  if (draft?.state !== "written") return { ...nothing, state: draft?.state ?? null };
  const text = draftText(draft.text);
  // A question back, or a refusal, is no ticket.
  if (!text) return { ...nothing, state: "failed" };
  const { type, project, ...texts } = partsOf(text);
  const [{ cwd, heardAt }, projects] = await Promise.all([sessionOf(paseo, agentId), ticketApi(connection).projects()]);
  return {
    state: "written",
    ...texts,
    type: TYPES.find((one) => one === type) ?? null,
    project: projects.find(({ key }) => key === project)?.key ?? (await projectOf(cwd, projects)),
    at,
    outdated: heardAt > at,
  };
}

/** The project that a folder is a checkout of. */
async function projectOf(cwd: string | null | undefined, projects: readonly Project[]): Promise<string | null> {
  const origin = cwd && (await originOf(cwd));
  const key = origin && remoteKey(origin);
  return (key && projects.find(({ repo_url }) => repo_url && remoteKey(repo_url) === key)?.key) || null;
}

/** Notes on the session which ticket was made of it last, for the app to say so before another one is. */
export const madeFrom = (paseo: Paseo, agentId: string, made: Made): Promise<void> => paseo.agents.ref(agentId).setMetadata({ [MADE]: made }).catch(() => undefined);

export const forgetDraft = (connection: Connection, agentId: string): void => forget(keyOf(connection, agentId));
