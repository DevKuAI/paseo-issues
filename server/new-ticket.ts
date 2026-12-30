import { type NewTicketDraft, type Project, TYPES } from "../shared/contracts";
import { ticketApi } from "./api";
import { ask, draftOf, forget } from "./ask";
import { type Connection, fail } from "./connection";
import { originOf } from "./git";
import { remoteKey } from "./projects";
import { PLACES } from "./prompt";
import type { Paseo } from "./sessions";

const request = (language: string, projects: readonly Project[], here: string | null) => [
  "Turn what this conversation found into a ticket for the team, whose reader has not seen the conversation. Answer with these tags alone:",
  "<title>What is wrong or wanted, in one line of at most 100 characters, without markup</title>",
  `<type>${TYPES.join(", ")}: the one that fits, where data is wrong data, feature is something new and question needs an answer only</type>`,
  "<project>The key of its project</project>",
  "<content>In Markdown: what is wrong or wanted, what is known about it with the evidence, and how to tell that it is done. Brief: a reader should take it in within a minute.</content>",
  "<context>In Markdown, for whoever carries on, a person or an agent: the conversation in short. What the user asked for and decided, with the reasons. What was looked at, tried and ruled out. The files, commands, errors and numbers that matter, exactly. What is open. Leave out what the content says already, and small talk. At most 800 words.</context>",
  `Projects: ${JSON.stringify(projects.map(({ key, name }) => ({ key, name })))}`,
  here ? `This session works in "${here}": take that one, unless the conversation is clearly about another.` : "Take the one that the conversation is about, and leave the tag empty when you cannot tell.",
  PLACES,
  "Say what you are not sure of. Leave out passwords, tokens and personal data.",
  `Do not change any files. Write in ${language}.`,
].join("\n");

/** A draft is for the server it was asked for: with another connected, it is not offered there. */
const keyOf = ({ url }: Connection, agentId: string) => `new ticket for ${url} from ${agentId}`;

async function sessionOf(paseo: Paseo, agentId: string) {
  const agent = paseo.agents.ref(agentId);
  if (!(await agent.refresh().catch(() => null))) return fail("no_session");
  return { agentId, status: agent.status, cwd: agent.cwd };
}

export async function draftFrom(paseo: Paseo, connection: Connection, agentId: string, language: string): Promise<void> {
  const [session, projects] = await Promise.all([sessionOf(paseo, agentId), ticketApi(connection).projects()]);
  await ask(paseo, session, keyOf(connection, agentId), request(language, projects, await projectOf(session.cwd, projects)));
}

const line = (text: string) => text.replace(/<\/?[a-z]+>/gu, "").replace(/^\s*#+\s*|\*\*/gu, "").replace(/\s+/gu, " ").trim().slice(0, 255);
/** What stands in a tag, up to its last end: a long text may name the tag itself. */
const inside = (text: string, tag: string): string => {
  const from = text.indexOf(`<${tag}>`);
  const to = text.lastIndexOf(`</${tag}>`);
  return from >= 0 && to > from ? text.slice(from + tag.length + 2, to).trim() : "";
};

/**
 * The parts of an answer. The context is cut off first, whatever else is amiss: it is for the team, and must
 * not end up in the content. An agent may not keep to the tags: then the first line is the title, and the
 * user sorts out the rest.
 */
export function partsOf(answer: string): { title: string; content: string; context: string; type: string; project: string } {
  const text = answer.trim();
  const at = /<\/content>\s*<context>/u.exec(text);
  const cut = at ? at.index + at[0].length - "<context>".length : text.indexOf("<context>");
  const [said, known] = cut < 0 ? [text, ""] : [text.slice(0, cut).trim(), text.slice(cut)];
  const head = said.split("<content>")[0] ?? "";
  const [first = "", ...rest] = said.split("\n");
  return {
    title: line(inside(head, "title")) || line(first),
    content: inside(said, "content") || rest.join("\n").trim(),
    context: inside(known, "context") || known.replace(/<\/?context>/gu, "").trim(),
    type: inside(head, "type"),
    project: inside(head, "project"),
  };
}

/** What the session wrote so far. The project is the one it names, else that of its folder. */
export async function readDraft(paseo: Paseo, connection: Connection, agentId: string): Promise<NewTicketDraft> {
  const nothing = { title: "", content: "", context: "", type: null, project: null };
  const draft = draftOf(keyOf(connection, agentId));
  if (draft?.state !== "written") return { ...nothing, state: draft?.state ?? null };
  const { type, project, ...texts } = partsOf(draft.text);
  const [{ cwd }, projects] = await Promise.all([sessionOf(paseo, agentId), ticketApi(connection).projects()]);
  return {
    state: "written",
    ...texts,
    type: TYPES.find((one) => one === type) ?? null,
    project: projects.find(({ key }) => key === project)?.key ?? (await projectOf(cwd, projects)),
  };
}

/** The project that a folder is a checkout of. */
async function projectOf(cwd: string | null | undefined, projects: readonly Project[]): Promise<string | null> {
  const origin = cwd && (await originOf(cwd));
  const key = origin && remoteKey(origin);
  return (key && projects.find(({ repo_url }) => repo_url && remoteKey(repo_url) === key)?.key) || null;
}

export const forgetDraft = (connection: Connection, agentId: string): void => forget(keyOf(connection, agentId));
