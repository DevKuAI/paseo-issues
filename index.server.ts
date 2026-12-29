import type { PluginServerContext } from "@getpaseo/plugin/server";
import { ticketApi } from "./server/api";
import { changed, onChange } from "./server/changes";
import { fail, normalizeUrl, readConnection, requireConnection, writeConnection } from "./server/connection";
import { askForNote, assign, prepare } from "./server/handover";
import { localPath, matchedPath } from "./server/projects";
import { draftFrom, forgetDraft, readDraft } from "./server/new-ticket";
import { type Paseo, choices, sessionsOf, ticketOf } from "./server/sessions";
import { start } from "./server/start";
import { ticketTools } from "./server/tools";
import { watch } from "./server/watch";
import { archive, carryOn, merge, pushBase, resultOf } from "./server/work";
import {
  OPEN,
  type Preferences,
  archiveWork,
  assignTicket,
  carryOnTicket,
  commentTicket,
  countTickets,
  confirmTicket,
  createTicket,
  getConnection,
  getDraft,
  getTicket,
  getWork,
  inScope,
  isWorkOf,
  listChoices,
  listProjects,
  listTickets,
  mergeWork,
  moveTicket,
  preferences,
  prepareHandover,
  pushWork,
  saveConnection,
  startTicket,
  watchTickets,
  writeDraft,
  writeHandover,
} from "./shared/contracts";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(preferences);
  const current = async (): Promise<Preferences> => {
    const state = await settings.read();
    return state.status === "ready" ? state.values : preferences.schema.parse({});
  };
  const watcher = watch(server);
  /** The connection, if it is still the one the app took the ticket from: #12 is another ticket elsewhere. */
  const sameServer = async (url: string) => {
    const connection = await requireConnection();
    return connection.url === url ? connection : fail("other_server");
  };

  server.handle(getConnection, async () => {
    const connection = await readConnection();
    if (!connection) return { url: "", hasToken: false, me: null, error: null };
    try {
      return { url: connection.url, hasToken: true, me: await ticketApi(connection).me(), error: null };
    } catch (error) {
      return { url: connection.url, hasToken: true, me: null, error: (error as Error).message };
    }
  });
  server.handle(saveConnection, async (input) => {
    const url = normalizeUrl(input.url);
    const saved = await readConnection();
    // The saved token belongs to the saved server: it is never sent to another.
    const token = input.token?.trim() || (saved?.url === url ? saved.token : fail("token_needed"));
    const me = await ticketApi({ url, token }).me();
    if (me.role === "service") fail("service_token");
    await writeConnection({ url, token });
    changed();
    // What waits now is known from here on; what comes after is news.
    watcher.look();
    return { me };
  });

  server.handle(watchTickets, (_input, { push, signal }) => onChange(signal, () => void push({})));
  server.handle(listTickets, async ({ closed }) => {
    const connection = await requireConnection();
    const client = ticketApi(connection);
    const [me, { tickets, truncated }] = await Promise.all([client.me(), client.tickets({ status: closed ? [closed] : OPEN })]);
    return { server: connection.url, me, tickets: tickets.sort((a, b) => b.updated_at.localeCompare(a.updated_at)), truncated };
  });
  server.handle(countTickets, async () => {
    const connection = await readConnection();
    if (!connection) return { counts: null };
    const client = ticketApi(connection);
    const [me, { tickets }] = await Promise.all([client.me(), client.tickets({ status: OPEN })]);
    const mine: Record<string, number> = {};
    for (const ticket of tickets) if (inScope(ticket, "mine", me)) mine[ticket.status] = (mine[ticket.status] ?? 0) + 1;
    return { counts: { free: tickets.filter((ticket) => inScope(ticket, "free", me)).length, mine } };
  });
  server.handle(getTicket, async ({ server: url, id }, { paseo }) => {
    const connection = await sameServer(url);
    const client = ticketApi(connection);
    const [ticket, me, { projects }, sessions, { projectPaths }] = await Promise.all([
      client.ticket(id),
      client.me(),
      paseo.projects.list(),
      sessionsOf(paseo, connection.url, id),
      current(),
    ]);
    return { ticket, me, localPath: localPath(url, ticket.project, projectPaths, projects), sessions };
  });
  server.handle(moveTicket, async ({ server: url, id, status, note, public: isPublic }) => {
    await ticketApi(await sameServer(url)).move(id, status, note, isPublic);
    return {};
  });
  server.handle(commentTicket, async ({ server: url, id, body, public: isPublic }) => {
    await ticketApi(await sameServer(url)).comment(id, body, isPublic);
    return {};
  });

  /** A ticket with the project's folder on this host, for what is done there: none when the work is someone else's, on their computer. */
  const local = async ({ server: url, id }: { server: string; id: number }, paseo: Paseo) => {
    const connection = await sameServer(url);
    const client = ticketApi(connection);
    const [ticket, me, { projects }, { projectPaths }] = await Promise.all([client.ticket(id), client.me(), paseo.projects.list(), current()]);
    return [paseo, connection, ticket, isWorkOf(ticket, me) ? localPath(url, ticket.project, projectPaths, projects) : null] as const;
  };
  server.handle(getWork, async (input, { paseo }) => ({ work: await resultOf(...(await local(input, paseo))) }));
  server.handle(mergeWork, async (input, { paseo }) => {
    await merge(...(await local(input, paseo)), input);
    return {};
  });
  server.handle(pushWork, async (input, { paseo }) => {
    await pushBase(...(await local(input, paseo)), input);
    return {};
  });
  server.handle(archiveWork, async (input, { paseo }) => {
    await archive(...(await local(input, paseo)), input);
    return {};
  });
  server.handle(carryOnTicket, async ({ server: url, id }, { paseo }) => carryOn(paseo, await sameServer(url), id));

  server.handle(createTicket, async ({ server: url, agentId, ...input }) => {
    const connection = await sameServer(url);
    const { id } = await ticketApi(connection).create(input);
    if (agentId) forgetDraft(connection, agentId);
    return { id };
  });
  server.handle(confirmTicket, async ({ server: url, id, version, confirmation, title, content }) => {
    await ticketApi(await sameServer(url)).confirm(id, version, confirmation, title, content);
    return {};
  });
  server.handle(writeDraft, async ({ agentId, language }, { paseo }) => {
    await draftFrom(paseo, await requireConnection(), agentId, language);
    return {};
  });
  server.handle(getDraft, async ({ agentId }, { paseo }) => readDraft(paseo, await requireConnection(), agentId));

  server.handle(prepareHandover, async ({ server: url, id }, { paseo }) => prepare(paseo, await sameServer(url), id));
  server.handle(writeHandover, async ({ server: url, id }, { paseo }) => {
    await askForNote(paseo, await sameServer(url), id);
    return {};
  });
  server.handle(assignTicket, async (input, { paseo }) => {
    await assign(input, paseo, await sameServer(input.server));
    return {};
  });

  server.handle(listProjects, async (_input, { paseo }) => {
    const connection = await requireConnection();
    const [remote, { projects }] = await Promise.all([ticketApi(connection).projects(), paseo.projects.list()]);
    return {
      server: connection.url,
      projects: remote.map((project) => ({ ...project, matchedPath: matchedPath(project.repo_url, projects) })),
      local: projects.map((project) => ({ name: project.projectCustomName ?? project.projectDisplayName, path: project.projectRootPath })),
    };
  });
  server.handle(listChoices, (_input, { paseo }) => choices(paseo));
  server.handle(startTicket, async (input, { paseo }) => start(input, await sameServer(input.server), paseo, await current()));

  server.addHook("agent.open.before", async ({ request }) => {
    const connection = await readConnection();
    if (!connection || ticketOf(request.labels, connection.url) === null) return;
    return { ...request, tools: [...request.tools, ...ticketTools(request.labels)] };
  });

  return watcher.stop;
}
