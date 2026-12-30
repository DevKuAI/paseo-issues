import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import type { RpcInput } from "@getpaseo/plugin";
import { z } from "zod";
import { CATEGORIES, type Checkout, type Left, type Person, type Planned, type ProjectSettings, type applyPlan, type askForPlan, type fetchProjects } from "../shared/contracts";
import { type TicketApi, ticketApi } from "./api";
import { REQUESTS } from "../shared/requests";
import { ask, draftOf } from "./ask";
import { type Connection, fail } from "./connection";
import { defaultBranchOf, originOf } from "./git";
import { remoteKey } from "./projects";
import { type Paseo, launchConfig } from "./sessions";

type Setup = Awaited<ReturnType<TicketApi["setup"]>>;
type SetupProject = Setup["projects"][number];

const KEY = /^[a-z0-9][a-z0-9_-]{0,49}$/;

/** A Git address without a password or user that a checkout's may carry. SSH needs its user. */
export function publicUrl(address: string): string {
  try {
    const url = new URL(address);
    if (url.protocol !== "http:" && url.protocol !== "https:") return address;
    url.username = "";
    url.password = "";
    return url.href;
  } catch {
    return address;
  }
}

/** The projects of this host that have a Git address, and which of the server's each one is. */
export async function checkouts(paseo: Paseo, known: readonly { key: string; repo_url: string | null }[]): Promise<Checkout[]> {
  const { projects } = await paseo.projects.list();
  const keys = new Map(known.flatMap(({ key, repo_url }) => (repo_url ? [[remoteKey(repo_url), key] as const] : [])));
  const found = await Promise.all(
    projects.map(async (item) => {
      const origin = await originOf(item.projectRootPath);
      const remote = origin && remoteKey(origin);
      return origin && remote ? { name: item.projectCustomName ?? item.projectDisplayName, path: item.projectRootPath, repoUrl: publicUrl(origin), key: keys.get(remote) ?? null } : null;
    }),
  );
  return found.filter((item) => item !== null);
}

export const settingsOf = ({ name, repo_url, default_branch, category, needs_confirmation, members }: SetupProject): ProjectSettings => ({
  name,
  repo_url,
  default_branch,
  ...(category ? { category } : {}),
  needs_confirmation,
  member_ids: members.map(({ id }) => id),
});

/** What an agent answers. It names people, since it has no use for their numbers. */
const answered = z.object({
  projects: z
    .array(
      z.object({
        key: z.string(),
        path: z.string().nullish(),
        name: z.string().trim().min(1).max(120).optional(),
        repo_url: z.string().max(500).optional(),
        default_branch: z.string().optional(),
        category: z.enum(CATEGORIES).optional(),
        needs_confirmation: z.boolean().optional(),
        members: z.array(z.string()).optional(),
      }),
    )
    .max(100),
  notes: z.string().default(""),
});

type Local = Checkout & { branch: string | null };

/**
 * Turns an agent's answer into changes for the user to look at. What it leaves out stays as it is. For a
 * new project the address is the checkout's own, not what the agent says. What does not hold is left out
 * and listed.
 */
export function planOf(text: string, { projects, people }: Setup, local: readonly Local[]): { changes: Planned[]; notes: string; left: Left[] } | null {
  const [from, to] = [text.indexOf("{"), text.lastIndexOf("}")];
  let json: unknown;
  try {
    json = JSON.parse(text.slice(from, to + 1));
  } catch {
    return null;
  }
  const answer = answered.safeParse(json);
  if (!answer.success) return null;
  const left: Left[] = [];
  const changes = new Map<string, Planned>();
  // A server from before there were categories leaves them out.
  const sorts = projects.every(({ category }) => category);
  for (const { key, path, members, ...item } of answer.data.projects) {
    const there = projects.find((project) => project.key === key);
    const folder = path ? local.find((one) => one.path === path) : undefined;
    // A folder is only given for a project to add: with one, what exists by now is not changed instead.
    if (folder?.key) left.push({ why: "is_project", about: folder.key });
    else if (path && there) left.push({ why: "key_taken", about: key });
    else if (path ? !folder || !KEY.test(key) : !there) left.push({ why: "no_project", about: key });
    else {
      const seen = there ? settingsOf(there) : null;
      const now = seen ?? { name: folder?.name ?? key, repo_url: folder?.repoUrl ?? "", default_branch: folder?.branch ?? "main", ...(sorts ? { category: "client" as const } : {}), needs_confirmation: true, member_ids: [] };
      const { ids, unclear } = idsOf(members, withMembers(people, there ? [there] : []), now.member_ids);
      left.push(...unclear.map((about) => ({ why: "no_person" as const, about })));
      const wanted: ProjectSettings = {
        name: item.name ?? now.name,
        repo_url: there && item.repo_url !== undefined ? publicUrl(item.repo_url.trim()) : now.repo_url,
        // The server says when it is no good, and the user corrects it.
        default_branch: item.default_branch?.trim() || now.default_branch,
        // Not for a server that does not know it.
        ...(now.category ? { category: item.category ?? now.category } : {}),
        needs_confirmation: item.needs_confirmation ?? now.needs_confirmation,
        member_ids: ids,
      };
      // Whom to choose is for the user to say, so the people are shown to them.
      const set = seen ? { ...differences(seen, wanted), ...(unclear.length ? { member_ids: ids } : {}) } : wanted;
      if (Object.keys(set).length) changes.set(key, { key, seen, set });
    }
  }
  return { changes: [...changes.values()], notes: answer.data.notes.trim(), left };
}

/** Who may be put in a project, and who is in one although their account was switched off. */
const withMembers = (people: readonly Person[], projects: readonly SetupProject[]): (Person & { active: boolean })[] => [
  ...people.map((item) => ({ ...item, active: true })),
  ...new Map(projects.flatMap(({ members }) => members.filter(({ id }) => !people.some((item) => item.id === id)).map((item) => [item.id, { ...item, active: false }] as const))).values(),
];

/**
 * The numbers of people by name. A name that is nobody's, or stands for some of several people, is for the
 * user to sort out: until then whoever is in the project stays.
 */
function idsOf(names: readonly string[] | undefined, people: readonly Person[], now: readonly number[]): { ids: number[]; unclear: string[] } {
  if (!names) return { ids: [...now], unclear: [] };
  const wanted = new Map<string, number>();
  for (const name of names) wanted.set(name.trim(), (wanted.get(name.trim()) ?? 0) + 1);
  const ids: number[] = [];
  const unclear: string[] = [];
  for (const [name, count] of wanted) {
    const all = people.filter((person) => person.name === name).map(({ id }) => id);
    const inside = all.filter((id) => now.includes(id));
    const clear = all.length > 0 && (all.length <= count || inside.length === count);
    ids.push(...(clear && all.length <= count ? all : inside));
    if (!clear) unclear.push(name);
  }
  return { ids, unclear };
}

const sorted = (ids: readonly number[]) => JSON.stringify([...ids].sort((a, b) => a - b));

function differences(from: ProjectSettings, to: ProjectSettings): Partial<ProjectSettings> {
  const { member_ids, ...rest } = to;
  const set: Partial<ProjectSettings> = Object.fromEntries(Object.entries(rest).filter(([name, value]) => from[name as keyof typeof rest] !== value));
  return sorted(from.member_ids) === sorted(member_ids) ? set : { ...set, member_ids };
}

const RULES = [
  `${REQUESTS.setup} You only write a proposal: the user looks at it, corrects it and applies it. Do not change any files, do not run anything that does, and do not look for or use tokens.`,
  "For a project to add, look into its folder (README, package files, the Git branches) for a name that people of the team would use, and its default branch.",
  "category is client for work for a client, own for a product of the team itself. When you cannot tell, use client and say so in the notes.",
  "needs_confirmation says that new features wait until a client has agreed to them: true for work for a client, false for a team's own tools. When you cannot tell, leave it true and say so in the notes.",
  "Only name members that the user named or that are listed as people. Leave out of a project that exists whatever should stay as it is; members, when given, is the whole list.",
].join("\n");
const SHAPE = `Answer with this JSON alone:
{"projects":[{"key":"short-name","path":"/folder/of/a/new/project","name":"…","default_branch":"main","category":"client","needs_confirmation":true,"members":["…"]}],"notes":"- one short point a line, at most five"}
The notes are only for what the user has to check or decide. Leave out what the list shows anyway.
Give a path only for a project to add, and none for one that exists. The key is that of a project that exists, or for a new one a short name of lower case letters, digits, - and _.`;

export function planRequest(request: string, setup: Setup, local: readonly Local[], language: string): string {
  const people = new Map(setup.people.map(({ id, name }) => [id, name]));
  const projects = setup.projects.filter(({ active }) => active).map(({ key, members, active: _, ...rest }) => ({ key, ...rest, members: members.map(({ id, name }) => people.get(id) ?? name) }));
  return [
    RULES,
    `Projects on the server now:\n${JSON.stringify(projects)}`,
    `People: ${JSON.stringify([...people.values()])}`,
    ...(local.length ? [`Folders on this computer that the user wants to add as projects:\n${JSON.stringify(local.map(({ path, name, repoUrl, branch }) => ({ path, name, repo_url: repoUrl, default_branch: branch })))}`] : []),
    ...(request.trim() ? [`What the user asks for:\n${request.trim()}`] : []),
    `${SHAPE}\nWrite name and notes in ${language}.`,
  ].join("\n\n");
}

/** What each plan was asked of and for: its answer is read against the projects as they are when it is looked at. */
const plans = new Map<string, { url: string; agentId: string; paths: readonly string[] }>();

async function localOf(paseo: Paseo, setup: Setup, paths: readonly string[]): Promise<Local[]> {
  const all = await checkouts(paseo, setup.projects);
  return Promise.all(all.filter(({ path }) => paths.includes(path)).map(async (item) => ({ ...item, branch: await defaultBranchOf(item.path) })));
}

export async function askPlan(input: RpcInput<typeof askForPlan>, connection: Connection, paseo: Paseo): Promise<{ plan: string }> {
  const setup = await ticketApi(connection).setup();
  const local = (await localOf(paseo, setup, input.paths)).filter(({ key }) => key === null);
  const agentId = input.agentId ?? (await newSession(paseo, input.choiceId ?? "", local[0]?.path ?? homedir(), "Ticket server setup"));
  // It answers one at a time, and the list on the screen is the one that was asked for last.
  if ([...plans].some(([id, plan]) => plan.agentId === agentId && draftOf(id)?.state === "writing")) return fail("agent_busy");
  const agent = paseo.agents.ref(agentId);
  if (!(await agent.refresh().catch(() => null))) return fail("no_session");
  const plan = `plan ${randomUUID()}`;
  await ask(paseo, { agentId, status: agent.status }, plan, planRequest(input.request, setup, local, input.language));
  plans.set(plan, { url: connection.url, agentId, paths: local.map(({ path }) => path) });
  return { plan };
}

const newSession = async (paseo: Paseo, choiceId: string, cwd: string, title: string, prompt?: string): Promise<string> =>
  (await paseo.agents.create({ config: await launchConfig(paseo, choiceId), cwd, title, ...(prompt ? { prompt } : {}) })).id;

export async function readPlan(connection: Connection, id: string, paseo: Paseo) {
  const plan = plans.get(id);
  const draft = plan?.url === connection.url ? draftOf(id) : null;
  const about = { agentId: plan?.agentId ?? null, changes: [], left: [], people: [] };
  if (!plan || draft?.state !== "written") return { ...about, state: draft?.state ?? null, notes: "" };
  const setup = await ticketApi(connection).setup();
  const read = planOf(draft.text, setup, await localOf(paseo, setup, plan.paths));
  return read ? { ...about, state: "written" as const, ...read, people: withMembers(setup.people, setup.projects) } : { ...about, state: "failed" as const, notes: draft.text.slice(0, 2000) };
}

export async function apply({ key, seen, project }: Omit<RpcInput<typeof applyPlan>, "server">, connection: Connection): Promise<void> {
  const api = ticketApi(connection);
  await (seen ? api.updateProject(key, seen, project) : api.createProject(key, project));
}

/** A session that clones what is missing. Where to is for the user to say, so it asks. */
export async function fetchMissing(input: RpcInput<typeof fetchProjects>, connection: Connection, paseo: Paseo): Promise<{ agentId: string }> {
  const wanted = (await ticketApi(connection).projects()).filter(({ key, repo_url }) => repo_url && input.keys.includes(key));
  if (!wanted.length) return fail("no_local_project");
  const prompt = [
    "Bring these projects of the user's team to this computer:",
    JSON.stringify(wanted.map(({ name, repo_url }) => ({ name, repo_url: publicUrl(repo_url ?? "") }))),
    [
      "- First ask in which folder they should go, and suggest the one where the user's other projects are.",
      "- Clone each with git into a folder of its own. Leave folders that exist alone.",
      "- When git is refused, say which access is missing. Do not ask for passwords or tokens in the chat, and do not change Git or SSH settings.",
      "- Then make each known to Paseo with `paseo project create <folder>`.",
      "- End with a list of what is there now and what is not.",
    ].join("\n"),
    `Write in ${input.language}.`,
  ].join("\n\n");
  return { agentId: await newSession(paseo, input.choiceId, homedir(), "Fetch ticket projects", prompt) };
}
