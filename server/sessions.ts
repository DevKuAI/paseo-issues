import { createHash } from "node:crypto";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { type Choice, LINKED_LABEL, type Session, TEXT_LABEL, TICKET_LABEL, type Ticket, plain } from "../shared/contracts";
import { fail } from "./connection";
import { ownLabels } from "./owned";

export type Paseo = PluginHandlerContext["paseo"];

/** The label names the server too: #12 is another ticket elsewhere. */
export const labelOf = (url: string, id: number): string => `${url}#${id}`;

/** The ticket an agent is for, or null when it is for none of the connected server. */
export function ticketOf(labels: Readonly<Record<string, string>> | undefined, url: string): number | null {
  const label = labels?.[TICKET_LABEL];
  if (!label?.startsWith(`${url}#`)) return null;
  const id = Number(label.slice(url.length + 1));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Short for a ticket's title and content, however their lines end. */
export const textMark = ({ title, content }: Pick<Ticket, "title" | "content">): string =>
  createHash("sha256").update(JSON.stringify([plain(title), plain(content)])).digest("hex").slice(0, 16);

/** Whether the client has agreed to another text since a session was started. One from before sessions were marked passes. */
export const outdated = (labels: Readonly<Record<string, string>> | undefined, ticket: Ticket): boolean => {
  const mark = labels?.[TEXT_LABEL];
  return Boolean(mark && ticket.confirmation && mark !== textMark(ticket));
};

/** When an agent last submitted its ticket, in its metadata: of several on one ticket, that one's work is reviewed. */
export const SUBMITTED = "paseo-issues.submitted";

/** Whether a session was started for its ticket: its folder and branch are the ticket's. One that was linked may be about anything else besides. */
export const isStarted = ({ labels }: { labels: Readonly<Record<string, string>> }): boolean => !labels[LINKED_LABEL];

/** A ticket's agents, the one that started or submitted last first; one that was only linked comes after them until it submits. */
export async function sessionsOf(paseo: Paseo, url: string, id: number): Promise<(Session & { cwd: string; workspaceId: string | null; labels: Record<string, string> })[]> {
  const label = labelOf(url, id);
  const { entries } = await paseo.agents.list({ filter: { labels: { [TICKET_LABEL]: label } } });
  // An agent may have put the label on another one: only what this plugin started counts.
  const own = await Promise.all(entries.map(async ({ agent }) => ({ ...agent, labels: await ownLabels(agent.id) })));
  return own
    .flatMap((agent) => (agent.labels?.[TICKET_LABEL] === label ? [{ ...agent, labels: { ...agent.labels } }] : []))
    .sort((a, b) => lastOf(b).localeCompare(lastOf(a)))
    .map((agent) => ({ agentId: agent.id, title: agent.title ?? null, status: agent.status, cwd: agent.cwd, workspaceId: agent.workspaceId ?? null, labels: agent.labels }));
}

const lastOf = ({ createdAt, metadata, labels }: { createdAt: string; metadata?: Record<string, unknown>; labels: Record<string, string> }): string => {
  const submitted = metadata?.[SUBMITTED];
  const began = isStarted({ labels }) ? createdAt : "";
  return typeof submitted === "string" && submitted > began ? submitted : began;
};

/** Notes that the work of this session was submitted. It only tells sessions apart: the ticket has moved by now. */
export async function submittedBy(paseo: Paseo, url: string, id: number, agentId: string): Promise<void> {
  if (ticketOf((await ownLabels(agentId)) ?? undefined, url) !== id) return;
  await paseo.agents.ref(agentId).setMetadata({ [SUBMITTED]: new Date().toISOString() }).catch(() => undefined);
}

type Snapshot = Awaited<ReturnType<Paseo["providers"]["waitForReady"]>>["entries"];
type Profile = NonNullable<Awaited<ReturnType<Paseo["config"]["get"]>>["config"]["agentProfiles"]>[number];
export type LaunchConfig = Parameters<Paseo["agents"]["create"]>[0]["config"];

const read = async (paseo: Paseo): Promise<{ profiles: readonly Profile[]; providers: Snapshot }> => {
  const [{ config }, { entries }] = await Promise.all([paseo.config.get(), paseo.providers.waitForReady()]);
  return { profiles: config.agentProfiles ?? [], providers: entries.filter((entry) => entry.enabled && entry.status === "ready") };
};

/** The model a profile runs, the provider's default one when it names none; null when it cannot run here. */
function modelOf(profile: Profile, providers: Snapshot): string | null {
  const provider = providers.find((entry) => entry.provider === profile.provider);
  if (!provider) return null;
  const models = provider.models ?? [];
  return profile.model || (models.find((item) => item.isDefault) ?? models[0])?.id || null;
}

/** What a session may run with: the host's agent profiles first, as its owner set them up, then plain models. */
export async function choices(paseo: Paseo): Promise<{ profiles: Choice[]; models: Choice[] }> {
  const { profiles, providers } = await read(paseo);
  return {
    profiles: profiles
      .filter((profile) => modelOf(profile, providers))
      .map((profile) => ({ id: `profile:${profile.id}`, label: profile.name ?? profile.id, notes: profile.notes || null })),
    models: providers.flatMap((entry) =>
      (entry.models ?? []).map((model) => ({ id: `model:${entry.provider}/${model.id}`, label: `${entry.label ?? entry.provider} · ${model.label}`, notes: null })),
    ),
  };
}

/** All that a choice stands for, read anew: a profile brings its instructions and options, not only its model. */
export async function launchConfig(paseo: Paseo, choiceId: string): Promise<LaunchConfig> {
  const { profiles, providers } = await read(paseo);
  const profile = profiles.find((item) => choiceId === `profile:${item.id}`);
  if (profile) {
    const model = modelOf(profile, providers);
    if (!model) return fail("no_model");
    return {
      provider: `${profile.provider}/${model}`,
      modeId: profile.modeId || undefined,
      thinkingOptionId: profile.thinkingOptionId || undefined,
      systemPrompt: profile.systemPrompt || undefined,
      // featureValues is the older name; what options says counts.
      options: { ...profile.featureValues, ...profile.options },
    };
  }
  for (const entry of providers) {
    const model = entry.models?.find((item) => choiceId === `model:${entry.provider}/${item.id}`);
    if (model) return { provider: `${entry.provider}/${model.id}`, modeId: entry.defaultModeId ?? undefined };
  }
  return fail("no_model");
}
